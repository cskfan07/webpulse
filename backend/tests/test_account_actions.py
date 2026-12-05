from uuid import uuid4
from fastapi.testclient import TestClient
from app.main import app
from app.modules.accounts.rate_limit import _attempts
from test_accounts import HEADERS, register

ADDRESS = {'recipient':'Offline Check','street':'Example street','city':'Pune','postal_code':'411002'}


def submit(client, cid, action, operation=None, headers=HEADERS):
    return client.post('/api/account/actions', headers=headers, json={'customer_id': cid, 'operation_id': operation or str(uuid4()), 'action':action})


def test_account_action_auth_and_address_ownership():
    _attempts.clear()
    with TestClient(app) as a, TestClient(app) as b:
        action = {'kind':'add_address','address':ADDRESS}
        assert submit(a, 1, action).status_code == 401
        aid = register(a).json()['id']; bid = register(b, 'other@example.com').json()['id']
        assert submit(a,bid,action).status_code == 403
        assert submit(a,aid,action,headers={}).status_code == 403
        r = submit(a,aid,action); assert r.status_code == 200 and r.headers['cache-control'] == 'no-store'
        address_id = r.json()['addresses'][0]['id']
        assert submit(b,bid,{'kind':'remove_address','address_id':address_id,'expected_address':ADDRESS}).status_code == 404
        assert len(a.get('/api/account/addresses').json()) == 1


def test_account_action_retry_and_deletion_does_not_resurrect():
    _attempts.clear()
    with TestClient(app) as c:
        cid=register(c).json()['id']; key=str(uuid4()); action={'kind':'add_address','address':ADDRESS}
        first=submit(c,cid,action,key); assert first.status_code == 200
        assert submit(c,cid,action,key).json() == first.json()
        assert len(submit(c,cid,action).json()['addresses']) == 1
        assert submit(c,cid,{'kind':'profile','display_name':'New','expected_name':'Test Customer'},key).status_code == 409
        remove={'kind':'remove_address','address_id':first.json()['addresses'][0]['id'],'expected_address':ADDRESS}; remove_key=str(uuid4())
        assert submit(c,cid,remove,remove_key).json()['addresses'] == []
        assert submit(c,cid,remove,remove_key).json()['addresses'] == []
        assert submit(c,cid,action,key).json()['addresses'] == []


def test_profile_compare_and_set_and_session_revocation():
    _attempts.clear()
    with TestClient(app) as c:
        cid=register(c).json()['id']; action={'kind':'profile','display_name':'Offline name','expected_name':'Test Customer'}
        assert c.patch('/api/account/me', headers=HEADERS,json={'display_name':'Newer name'}).status_code == 200
        assert submit(c,cid,action).status_code == 409
        action['expected_name']='Newer name'; key=str(uuid4())
        assert submit(c,cid,action,key).json()['customer']['display_name']=='Offline name'
        assert c.patch('/api/account/me', headers=HEADERS,json={'display_name':'Later name'}).status_code == 200
        assert submit(c,cid,action,key).json()['customer']['display_name']=='Later name'
        assert c.post('/api/account/logout',headers=HEADERS).status_code == 204
        assert submit(c,cid,action,key).status_code == 401


def test_stale_address_removal_conflict():
    _attempts.clear()
    with TestClient(app) as c:
        cid=register(c).json()['id']
        address=submit(c,cid,{'kind':'add_address','address':ADDRESS}).json()['addresses'][0]
        assert submit(c,cid,{'kind':'remove_address','address_id':address['id'],'expected_address':{**ADDRESS,'street':'Old street'}}).status_code == 409
        assert c.get('/api/account/addresses').json() == [address]
