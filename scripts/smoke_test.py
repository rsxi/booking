#!/usr/bin/env python3
"""End-to-end smoke test for a running, fresh demo. Creates synthetic accounts."""
import concurrent.futures
import datetime as dt
import json
import os
import random
import time
import urllib.error
import urllib.request
from zoneinfo import ZoneInfo

BASE = os.environ.get("BOOKING_URL", "http://localhost:8080").rstrip("/")
RUN = random.randrange(1000000, 9000000)
MSK = ZoneInfo("Europe/Moscow")
DAY = (dt.datetime.now(MSK).date() + dt.timedelta(days=2))
DAY_STRING = DAY.isoformat()
START = f"{DAY_STRING}T10:00:00+03:00"

def call(path, method="GET", payload=None, token=None, want=200):
    request = urllib.request.Request(BASE + path, method=method,
        data=None if payload is None else json.dumps(payload).encode(),
        headers={"Content-Type": "application/json", **({"Authorization": "Bearer " + token} if token else {})})
    try:
        with urllib.request.urlopen(request, timeout=20) as response:
            status, raw = response.status, response.read()
    except urllib.error.HTTPError as exc:
        status, raw = exc.code, exc.read()
    assert status in (want if isinstance(want, tuple) else (want,)), (path, status, raw.decode(errors="replace")[:700], want)
    return status, json.loads(raw) if raw and raw.lstrip().startswith((b"{", b"[")) else raw

def api(path, *args, **kwargs):
    return call("/api/booking" + path, *args, **kwargs)

def auth(n, admin=False):
    phone = f"+790{RUN}{n}"
    _, result = api("/auth", "POST", {"phone": phone, "code": "0000", "firstName": "Тест", "lastName": f"Пользователь {n}", "businessName": f"Бизнес {n}" if admin else None, "administrator": admin})
    return result["token"], phone

def schedule(token, mode, capacity):
    _, result = api("/calendar", "PUT", {"weekdays":[1,2,3,4,5,6,7], "opensAt":"09:00", "closesAt":"18:00", "mode":mode, "capacity":capacity}, token)
    return result["id"]

def book(token, calendar, want=201):
    return api("/appointments", "POST", {"calendarId":calendar, "startsAt":START}, token, want)

def slot_remaining(calendar):
    _, slots = api(f"/public/{calendar}/slots?date={DAY_STRING}")
    return next(x["available"] for x in slots if x["time"] == "10:00")

if __name__ == "__main__":
    call("/", want=200)
    api("/auth", "POST", {"phone": "+79001000001", "code": "1111"}, want=401)
    # An unknown number on the login-only form must offer registration, not require hidden name fields.
    _, unknown = api("/auth", "POST", {"phone": f"+790{RUN}0", "code": "0000"}, want=404)
    assert "зарегистрирован" in str(unknown), unknown
    api("/appointments", want=401)
    owner, owner_phone = auth(1, True)
    owner2, _ = auth(2, True)
    clients = [auth(n)[0] for n in range(3, 8)]
    _, signed_in = api("/auth", "POST", {"phone": owner_phone, "code": "0000"})
    assert signed_in["person"]["administrator"]
    print("PASS: registration, login, invalid code and authentication boundary", flush=True)

    individual = schedule(owner, "INDIVIDUAL", 5)
    group = schedule(owner2, "GROUP", 2)
    _, info = api(f"/public/{individual}")
    assert info["capacity"] == 1 and info["mode"] == "INDIVIDUAL"
    assert slot_remaining(individual) == 1 and slot_remaining(group) == 2
    api("/calendar", "GET", token=clients[0], want=403)
    print("PASS: private admin calendars, stable public links and slots", flush=True)
    # The optional business name is not required. The public calendar uses the admin's name.
    _, no_name = api("/auth", "POST", {"phone": f"+790{RUN}8", "code": "0000", "firstName": "Тест", "lastName": "Без названия", "administrator": True})
    assert no_name["person"].get("businessName") is None
    no_name_token = no_name["token"]
    _, special = api("/calendar", "PUT", {"weekdays":[DAY.isoweekday()], "opensAt":"09:30", "closesAt":"11:45", "mode":"INDIVIDUAL", "capacity":1}, no_name_token)
    _, public = api(f"/public/{special['id']}")
    assert public["title"] == "Тест Без названия"
    assert "phone" not in public and "ownerId" not in public
    _, available = api(f"/public/{special['id']}/slots?date={DAY_STRING}")
    assert [slot["time"] for slot in available] == ["09:30","10:30"], available
    _, nonworking = api(f"/public/{special['id']}/slots?date={(DAY + dt.timedelta(days=1)).isoformat()}")
    assert nonworking == []
    api("/calendar", "PUT", {"weekdays":[DAY.isoweekday()], "opensAt":"09:30", "closesAt":"10:00", "mode":"INDIVIDUAL","capacity":1}, no_name_token, 400)
    stable_id = special["id"]
    _, saved_again = api("/calendar", "PUT", {"weekdays":[DAY.isoweekday()], "opensAt":"09:30", "closesAt":"11:45", "mode":"INDIVIDUAL","capacity":1}, no_name_token)
    assert saved_again["id"] == stable_id
    api("/appointments","POST",{"calendarId":stable_id,"startsAt":f"{DAY_STRING}T10:00:00+03:00"}, clients[0], 400)
    print("PASS: optional business name, working days, fixed 60-minute slots, invalid times and stable public link", flush=True)

    with concurrent.futures.ThreadPoolExecutor(max_workers=5) as pool:
        results = list(pool.map(lambda token: book(token, group, want=(201,409)), clients))
    winners = [i for i,(code,_) in enumerate(results) if code == 201]
    losers = [i for i,(code,_) in enumerate(results) if code == 409]
    assert len(winners) == 2 and len(losers) == 3, results
    assert slot_remaining(group) == 0
    book(clients[winners[0]], group, want=409)
    first_id = results[winners[0]][1]["id"]
    api(f"/appointments/{first_id}", "DELETE", token=clients[losers[0]], want=404)
    assert slot_remaining(group) == 0
    api(f"/appointments/{first_id}", "DELETE", token=clients[winners[0]], want=204)
    assert slot_remaining(group) == 1
    book(clients[losers[0]], group)
    assert slot_remaining(group) == 0
    print("PASS: concurrent group capacity, cancellation and released slot", flush=True)

    client = clients[losers[0]]
    with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
        results = list(pool.map(lambda token: book(token, individual, want=(201,409)), [client,clients[losers[1]]]))
    assert sorted(code for code,_ in results) == [201,409]
    assert slot_remaining(individual) == 0
    winner = client if results[0][0] == 201 else clients[losers[1]]
    appointment = next(result for code,result in results if code == 201)
    api(f"/appointments/{appointment['id']}", "DELETE", token=winner, want=204)
    book(client, individual)
    _, mine = api("/appointments", token=client)
    assert {x["calendarId"] for x in mine if x["status"] == "ACTIVE"} == {individual,group}
    _, owned = api("/calendar/appointments", token=owner)
    assert all(x["calendarId"] == individual for x in owned)
    _, owned2 = api("/calendar/appointments", token=owner2)
    assert all(x["calendarId"] == group for x in owned2)
    api("/calendar", "PUT", {"weekdays":[1,2,3,4,5,6,7], "opensAt":"13:00", "closesAt":"18:00", "mode":"INDIVIDUAL","capacity":1}, owner, 409)
    print("PASS: individual slot concurrency, multi-business client account, schedule edit guard", flush=True)

    for _ in range(20):
        _, hooks1 = api("/calendar/webhooks", token=owner)
        _, hooks2 = api("/calendar/webhooks", token=owner2)
        if len(hooks1) >= 2 and len(hooks2) >= 3 and all(x.get("deliveredAt") for x in hooks1+hooks2):
            break
        time.sleep(1)
    else:
        raise AssertionError(("Webhook not delivered", hooks1,hooks2))
    print("PASS: transactional outbox delivered all booking-created events to test receiver", flush=True)
    print("ALL SMOKE TESTS PASSED", flush=True)
