WhatsApp through Meta's official Cloud API. It ran against a stand-in for Meta, never against the real service.
Parked because it needs a Meta business account and a server with a domain for `whatsapp-relay.py`. HomeCore uses `wacli` with a number made for the TV instead.
To bring it back: `whatsapp.py` and `test_whatsapp.py` belong into `apps/api`, the state of `chats.py` that used them is in `chats.py` here. `homecore-api.service` then needs `ImportCredential=homecore.*` again.
