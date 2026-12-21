"""Focus sessions and breaks, tasks, habits, daily goal and categories."""
import sqlite3
from datetime import date, datetime, timedelta
from typing import Annotated, Literal
from uuid import UUID, uuid4

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

import core

router = APIRouter(prefix='/api/focus')
CATEGORIES = ['Software development', 'Business', 'Music production', 'Songwriting',
              'Reading', 'Language learning', 'Exercise', 'Family time']
BREAK_OFFER_S = 15 * 60                         # after that it is too late for a break
SCHEMA = '''
CREATE TABLE IF NOT EXISTS categories (name TEXT PRIMARY KEY, position INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS sessions (
    id TEXT PRIMARY KEY, category TEXT NOT NULL, planned_min INTEGER NOT NULL,
    state TEXT NOT NULL CHECK (state IN ('running', 'paused', 'completed', 'cancelled')));
-- Only one session can be open at a time.
CREATE UNIQUE INDEX IF NOT EXISTS one_open ON sessions ((1)) WHERE state IN ('running', 'paused');
-- Every pause closes a segment, so time worked is the sum of the segments.
CREATE TABLE IF NOT EXISTS segments (
    session_id TEXT NOT NULL REFERENCES sessions (id), start REAL NOT NULL, end REAL);
-- done is the time it was finished. At most one task is the current one.
CREATE TABLE IF NOT EXISTS tasks (
    id INTEGER PRIMARY KEY, title TEXT NOT NULL, category TEXT, done REAL, current INTEGER NOT NULL DEFAULT 0, position INTEGER NOT NULL);
-- days holds the weekdays as digits, 0 is Monday.
CREATE TABLE IF NOT EXISTS habits (id INTEGER PRIMARY KEY, name TEXT NOT NULL, days TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS habit_days (
    habit_id INTEGER NOT NULL REFERENCES habits (id) ON DELETE CASCADE, date TEXT NOT NULL, PRIMARY KEY (habit_id, date));
'''


def setup():
    # Databases from before tasks existed lack this column, so it is added here for new and old ones alike.
    if 'task_id' not in [c['name'] for c in core.db.execute('PRAGMA table_info(sessions)')]:
        core.db.execute('ALTER TABLE sessions ADD COLUMN task_id INTEGER REFERENCES tasks (id) ON DELETE SET NULL')
    if not core.db.execute('SELECT 1 FROM categories').fetchone():
        core.db.executemany('INSERT INTO categories VALUES (?, ?)', [(c, i) for i, c in enumerate(CATEGORIES)])


def open_session():
    row = core.db.execute('''SELECT sessions.*, title AS task FROM sessions LEFT JOIN tasks ON tasks.id = task_id
                             WHERE state IN ('running', 'paused')''').fetchone()
    if not row:
        return None
    elapsed = core.db.execute('SELECT COALESCE(SUM(COALESCE(end, ?) - start), 0) FROM segments WHERE session_id = ?',
                              (core.now(), row['id'])).fetchone()[0]
    return {**row, 'elapsed_s': elapsed}


def close(session_id, state, at):
    with core.transaction() as db:
        db.execute('UPDATE segments SET end = ? WHERE session_id = ? AND end IS NULL', (at, session_id))
        db.execute('UPDATE sessions SET state = ? WHERE id = ?', (state, session_id))
    core.changed()


def tick():
    """Ends a session at its planned time, even if the Pi was off at that moment."""
    s = open_session()
    if s and s['state'] == 'running' and s['elapsed_s'] >= s['planned_min'] * 60:
        close(s['id'], 'completed', core.now() - (s['elapsed_s'] - s['planned_min'] * 60))
    if 0 <= core.now() - float(core.setting('break_end', 0)) < 2:
        core.changed()                          # the screens see the end of a break right away


def midnight():
    return datetime.fromtimestamp(core.now()).replace(hour=0, minute=0, second=0, microsecond=0)


def recent(limit):
    """The last completed sessions, newest first."""
    rows = core.db.execute('''
        SELECT sessions.id, sessions.category, title AS task, MAX(end) AS ended, ROUND(SUM(end - start) / 60, 1) AS minutes
        FROM sessions JOIN segments ON session_id = sessions.id LEFT JOIN tasks ON tasks.id = task_id
        WHERE state = 'completed' GROUP BY sessions.id ORDER BY ended DESC LIMIT ?''', (limit,))
    return [dict(r) for r in rows]


def rest():
    """The break after the last session, offered or running: one minute for every five of focus. It never counts as focus."""
    last = recent(1)
    if not last or open_session():
        return None
    total, end = round(last[0]['minutes'] / 5) * 60, float(core.setting('break_end', 0))
    if core.now() < end:
        return {'total_s': total, 'elapsed_s': total - (end - core.now()), 'running': True}
    if total and end < last[0]['ended'] and core.now() < last[0]['ended'] + BREAK_OFFER_S:
        return {'total_s': total, 'elapsed_s': 0, 'running': False}


def streak(days, ticked, today):
    """How many planned days in a row were ticked, counted back from today.

    Days the habit is not planned for neither break nor extend it. Today counts once it is ticked and breaks nothing before that.
    """
    count, day = 0, today
    while True:
        if str(day.weekday()) in days:
            if day.isoformat() in ticked:
                count += 1
            elif day != today:
                return count
        day -= timedelta(days=1)


def habits():
    today, result = midnight().date(), []
    for h in core.db.execute('SELECT * FROM habits ORDER BY id').fetchall():
        ticked = {r['date'] for r in core.db.execute('SELECT date FROM habit_days WHERE habit_id = ?', (h['id'],))}
        result.append({'id': h['id'], 'name': h['name'], 'days': [int(d) for d in h['days']], 'due': str(today.weekday()) in h['days'],
                       'done': today.isoformat() in ticked, 'streak': streak(h['days'], ticked, today)})
    return result


def tasks():
    """Open tasks in their order, then those finished today."""
    rows = core.db.execute('''
        SELECT tasks.id, title, tasks.category, current, done IS NOT NULL AS done, CAST(COALESCE(SUM(COALESCE(end, ?) - start), 0) / 60 AS INTEGER) AS min
        FROM tasks LEFT JOIN sessions ON task_id = tasks.id AND state != 'cancelled' LEFT JOIN segments ON session_id = sessions.id
        WHERE done IS NULL OR done >= ? GROUP BY tasks.id ORDER BY tasks.done, position''', (core.now(), midnight().timestamp()))
    return [{**r, 'current': bool(r['current']), 'done': bool(r['done'])} for r in rows]


def by_day(days):
    """Minutes per category, completed sessions and finished tasks for each of the last days, in local time. Cancelled sessions do not count."""
    today = midnight()
    result = []
    for n in range(days - 1, -1, -1):
        day = today - timedelta(days=n)
        a, b = day.timestamp(), (day + timedelta(days=1)).timestamp()
        rows = core.db.execute('''
            SELECT category, SUM(MIN(COALESCE(end, :now), :b) - MAX(start, :a)) / 60 AS minutes
            FROM segments JOIN sessions ON id = session_id
            WHERE state != 'cancelled' AND start < :b AND COALESCE(end, :now) > :a GROUP BY category''',
                               {'now': core.now(), 'a': a, 'b': b})
        result.append({'date': day.date().isoformat(), 'categories': {r['category']: round(r['minutes'], 1) for r in rows},
                       'sessions': core.db.execute('''
                           SELECT COUNT(*) FROM (SELECT MAX(end) AS ended FROM segments JOIN sessions ON id = session_id
                           WHERE state = 'completed' GROUP BY id) WHERE ended >= ? AND ended < ?''', (a, b)).fetchone()[0],
                       'tasks': core.db.execute('SELECT COUNT(*) FROM tasks WHERE done >= ? AND done < ?', (a, b)).fetchone()[0]})
    return result


def state():
    days = by_day(7)
    week = [sum(d['categories'].values()) for d in days]
    goal = core.setting('goal_min')
    return {'today_min': int(week[-1]), 'week_min': int(sum(week)), 'goal_min': goal and int(goal), 'session': open_session(), 'break': rest(),
            'week': days, 'tasks': tasks(), 'habits': habits(),
            'categories': [r['name'] for r in core.db.execute('SELECT name FROM categories ORDER BY position')]}


class NewSession(BaseModel):
    id: UUID = Field(default_factory=uuid4)     # made by the device, so a repeated request is not a second session
    category: str
    planned_min: int = Field(ge=1, le=240)
    task_id: int | None = None


class SessionChange(BaseModel):
    action: Literal['pause', 'resume', 'complete', 'cancel']


class NewTask(BaseModel):
    title: str = Field(min_length=1, max_length=80)
    category: str | None = None


class TaskChange(BaseModel):
    done: bool | None = None
    current: bool | None = None


class NewHabit(BaseModel):
    name: str = Field(min_length=1, max_length=60)
    days: set[Annotated[int, Field(ge=0, le=6)]] = Field(min_length=1)


class Settings(BaseModel):
    goal_min: int = Field(ge=15, le=960)


class Categories(BaseModel):
    names: list[str] = Field(min_length=1, max_length=30)


def check_category(name):
    if not core.db.execute('SELECT 1 FROM categories WHERE name = ?', (name,)).fetchone():
        raise HTTPException(422, 'Unknown category')


@router.get('/sessions')
async def get_sessions(limit: int = 20):
    return recent(max(1, min(limit, 100)))


@router.post('/sessions', status_code=201)
async def start_session(new: NewSession):
    tick()
    if core.db.execute('SELECT 1 FROM sessions WHERE id = ?', (str(new.id),)).fetchone():
        return state()
    check_category(new.category)
    if new.task_id is not None and not core.db.execute('SELECT 1 FROM tasks WHERE id = ? AND done IS NULL', (new.task_id,)).fetchone():
        raise HTTPException(422, 'This task is finished or deleted')
    try:
        with core.transaction() as db:
            db.execute("INSERT INTO sessions (id, category, planned_min, state, task_id) VALUES (?, ?, ?, 'running', ?)",
                       (str(new.id), new.category, new.planned_min, new.task_id))
            db.execute('INSERT INTO segments VALUES (?, ?, NULL)', (str(new.id), core.now()))
            core.save_setting('break_end', core.now())      # a new session ends the break, or the offer of one
    except sqlite3.IntegrityError:
        raise HTTPException(409, 'Another session is already open')
    core.changed()
    return state()


@router.patch('/sessions/{session_id}')
async def change_session(session_id: UUID, change: SessionChange):
    tick()
    s = open_session()
    if not s or s['id'] != str(session_id):
        raise HTTPException(409, 'This session is not open')
    allowed = {'running': ('pause', 'complete', 'cancel'), 'paused': ('resume', 'complete', 'cancel')}
    if change.action not in allowed[s['state']]:
        raise HTTPException(409, f"Cannot {change.action} a {s['state']} session")
    if change.action == 'resume':
        with core.transaction() as db:
            db.execute("UPDATE sessions SET state = 'running' WHERE id = ?", (s['id'],))
            db.execute('INSERT INTO segments VALUES (?, ?, NULL)', (s['id'], core.now()))
        core.changed()
    else:
        close(s['id'], {'pause': 'paused', 'complete': 'completed', 'cancel': 'cancelled'}[change.action], core.now())
    return state()


@router.post('/break')
async def start_break():
    b = rest()
    if not b:
        raise HTTPException(409, 'A break comes after a finished session')
    if not b['running']:
        core.save_setting('break_end', core.now() + b['total_s'])
        core.changed()
    return state()


@router.delete('/break')
async def end_break():
    core.save_setting('break_end', core.now())
    core.changed()
    return state()


@router.post('/tasks', status_code=201)
async def add_task(new: NewTask):
    if not new.title.strip():
        raise HTTPException(422, 'Write what the task is')
    if new.category is not None:
        check_category(new.category)
    core.db.execute('INSERT INTO tasks (title, category, position) SELECT ?, ?, COALESCE(MAX(position), 0) + 1 FROM tasks',
                    (new.title.strip(), new.category))
    core.changed()
    return state()


@router.patch('/tasks/{task_id}')
async def change_task(task_id: int, change: TaskChange):
    task = core.db.execute('SELECT * FROM tasks WHERE id = ?', (task_id,)).fetchone()
    if not task:
        raise HTTPException(404, 'This task is deleted')
    if change.current and (task['done'] if change.done is None else change.done):
        raise HTTPException(409, 'This task is already finished')
    with core.transaction() as db:
        if change.done is not None:
            db.execute('UPDATE tasks SET done = ?, current = 0 WHERE id = ?', (core.now() if change.done else None, task_id))
        if change.current:                      # the current task also moves to the top
            db.execute('UPDATE tasks SET current = (id = ?)', (task_id,))
            db.execute('UPDATE tasks SET position = (SELECT MIN(position) FROM tasks) - 1 WHERE id = ?', (task_id,))
        elif change.current is False:
            db.execute('UPDATE tasks SET current = 0 WHERE id = ?', (task_id,))
    core.changed()
    return state()


@router.delete('/tasks/{task_id}')
async def delete_task(task_id: int):
    """The time spent on it still counts for its category."""
    core.db.execute('DELETE FROM tasks WHERE id = ?', (task_id,))
    core.changed()
    return state()


@router.post('/habits', status_code=201)
async def add_habit(new: NewHabit):
    if not new.name.strip():
        raise HTTPException(422, 'Write what the habit is')
    core.db.execute('INSERT INTO habits (name, days) VALUES (?, ?)', (new.name.strip(), ''.join(map(str, sorted(new.days)))))
    core.changed()
    return state()


@router.delete('/habits/{habit_id}')
async def delete_habit(habit_id: int):
    core.db.execute('DELETE FROM habits WHERE id = ?', (habit_id,))
    core.changed()
    return state()


@router.put('/habits/{habit_id}/days/{day}')
async def tick_habit(habit_id: int, day: date):
    habit = core.db.execute('SELECT days FROM habits WHERE id = ?', (habit_id,)).fetchone()
    if not habit:
        raise HTTPException(404, 'This habit is deleted')
    if day > midnight().date():
        raise HTTPException(422, 'This day has not come yet')
    if str(day.weekday()) not in habit['days']:
        raise HTTPException(409, 'This habit is not planned for this day')
    core.db.execute('INSERT OR IGNORE INTO habit_days VALUES (?, ?)', (habit_id, day.isoformat()))
    core.changed()
    return state()


@router.delete('/habits/{habit_id}/days/{day}')
async def untick_habit(habit_id: int, day: date):
    core.db.execute('DELETE FROM habit_days WHERE habit_id = ? AND date = ?', (habit_id, day.isoformat()))
    core.changed()
    return state()


@router.get('/summary')
async def summary(days: int = 7):
    return by_day(max(1, min(days, 90)))


@router.put('/settings')
async def put_settings(new: Settings):
    core.save_setting('goal_min', new.goal_min)
    core.changed()
    return state()


@router.put('/categories')
async def put_categories(new: Categories):
    names = list(dict.fromkeys(n.strip() for n in new.names if n.strip()))
    if not names:
        raise HTTPException(422, 'At least one category is needed')
    with core.transaction() as db:
        db.execute('DELETE FROM categories')
        db.executemany('INSERT INTO categories VALUES (?, ?)', [(n, i) for i, n in enumerate(names)])
        db.execute('UPDATE tasks SET category = NULL WHERE category NOT IN (SELECT name FROM categories)')
    core.changed()
    return state()
