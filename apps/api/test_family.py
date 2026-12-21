def put(api, what, value):
    return api.put('/api/family/' + what, json=value)


def test_special_days(api):
    assert api.state()['family']['days'] is None                    # the screen starts with its own list
    days = [{'name': 'New Year', 'shown': False}, {'name': "Mom's birthday", 'shown': True, 'month': 3, 'day': 14}]
    assert put(api, 'days', days).status_code == 200
    assert api.state()['family']['days'] == days
    assert put(api, 'days', [{'name': 'X', 'shown': True, 'month': 13, 'day': 1}]).status_code == 422


def test_bedtime(api):
    over = lambda: api.get('/api/family/bedtime').json()['over']
    assert api.state()['family']['bedtime'] is None and not over()
    put(api, 'bedtime', {'minutes': 30})
    f = api.state()['family']
    assert f['bedtime'] - f['now'] == 1800 and not over()
    api.wait(29); assert not over()
    api.wait(1); assert over()
    put(api, 'bedtime', {'minutes': 0})
    assert not over() and api.state()['family']['bedtime'] is None


def test_a_missed_bedtime_does_not_turn_the_tv_off_in_the_morning(api):
    put(api, 'bedtime', {'minutes': 15})
    api.wait(15 + 11)
    assert not api.get('/api/family/bedtime').json()['over'] and api.state()['family']['bedtime'] is None
