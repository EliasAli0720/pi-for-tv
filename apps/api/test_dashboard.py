def test_parts_are_saved_separately(api, phone):
    assert api.state()['dashboard'] == {'apps': [], 'family_mode': False, 'sounds': True, 'evening': True, 'ambient_min': 5}
    api.put('/api/dashboard', json={'apps': [{'name': 'YouTube'}, {'name': 'Netflix', 'hidden': True}]})
    api.put('/api/dashboard', json={'family_mode': True})
    d = api.state()['dashboard']
    assert d['family_mode'] and d['apps'] == [{'name': 'YouTube', 'hidden': False}, {'name': 'Netflix', 'hidden': True}]
    assert phone.put('/api/dashboard', json={'family_mode': False}).status_code == 403


def test_sounds_and_the_photos_when_idle(api):
    api.put('/api/dashboard', json={'sounds': False})
    api.put('/api/dashboard', json={'ambient_min': 20})
    d = api.state()['dashboard']
    assert d['sounds'] is False and d['ambient_min'] == 20 and d['family_mode'] is False
    assert api.put('/api/dashboard', json={'ambient_min': 0, 'sounds': True}).json()['ambient_min'] == 0      # 0 is off, and it is kept
    assert api.state()['dashboard']['sounds'] is True
    assert api.put('/api/dashboard', json={'evening': False}).json()['evening'] is False and api.state()['dashboard']['sounds'] is True
    for wrong in ({'ambient_min': 7}, {'ambient_min': -5}, {'ambient_min': 'soon'}, {'sounds': 'loud'}):
        assert api.put('/api/dashboard', json=wrong).status_code == 422
    assert api.state()['dashboard']['ambient_min'] == 0
