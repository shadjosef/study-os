"""Unit and live-socket tests for Study-OS USB-C 0ms local WebSocket hub (`app/pad_local_ws.py`)."""
from __future__ import annotations

import base64
import json
import os
import socket
import struct
import sys
import threading
import time
import unittest
import urllib.request
from http.server import ThreadingHTTPServer
from pathlib import Path
from unittest import mock

ROOT_DIR = Path(__file__).resolve().parents[2]
APP_DIR = ROOT_DIR / "app"
if str(APP_DIR) not in sys.path:
    sys.path.insert(0, str(APP_DIR))

import pad_local_ws  # noqa: E402
import server as study_server  # noqa: E402


def _make_client_frame(payload: bytes, opcode: int = 0x1, mask_key: bytes = b"\x12\x34\x56\x78") -> bytes:
    header = bytearray([0x80 | (opcode & 0x0F)])
    length = len(payload)
    if length < 126:
        header.append(0x80 | length)
    elif length < 65536:
        header.append(0x80 | 126)
        header.extend(struct.pack("!H", length))
    else:
        header.append(0x80 | 127)
        header.extend(struct.pack("!Q", length))
    masked = bytes(b ^ mask_key[i & 3] for i, b in enumerate(payload))
    return bytes(header) + mask_key + masked


def _ws_connect(port: int, path: str, origin: str | None = None) -> tuple[socket.socket, bytes]:
    sock = socket.create_connection(("127.0.0.1", port), timeout=4.0)
    sock.setsockopt(socket.IPPROTO_TCP, socket.TCP_NODELAY, 1)
    key = base64.b64encode(os.urandom(16)).decode("ascii")
    headers = [
        f"GET {path} HTTP/1.1",
        f"Host: 127.0.0.1:{port}",
        "Upgrade: websocket",
        "Connection: Upgrade",
        f"Sec-WebSocket-Key: {key}",
        "Sec-WebSocket-Version: 13",
    ]
    if origin is not None:
        headers.append(f"Origin: {origin}")
    req = ("\r\n".join(headers) + "\r\n\r\n").encode("ascii")
    sock.sendall(req)

    buf = b""
    while b"\r\n\r\n" not in buf:
        chunk = sock.recv(4096)
        if not chunk:
            break
        buf += chunk
    head, leftover = buf.split(b"\r\n\r\n", 1)
    return sock, head + b"\r\n\r\n" + leftover


def _read_server_text(sock: socket.socket) -> str:
    frame = pad_local_ws.recv_ws_frame(sock)
    if frame is None:
        raise AssertionError("Expected WebSocket frame from server")
    opcode, payload = frame
    if opcode != 0x1:
        raise AssertionError(f"Expected text frame, got opcode {opcode}")
    return payload.decode("utf-8")


class TestPadLocalWs(unittest.TestCase):
    def test_rfc6455_accept_and_frame_roundtrip(self) -> None:
        # RFC 6455 Section 1.3 official test vector
        self.assertEqual(
            pad_local_ws.compute_ws_accept("dGhlIHNhbXBsZSBub25jZQ=="),
            "s3pPLMBiTxaQ9kYGzzhZRbK+xOo=",
        )

        s_left, s_right = socket.socketpair()
        try:
            # Short unmasked frame
            s_left.sendall(pad_local_ws.encode_ws_frame(b"hello-wired", opcode=0x1))
            self.assertEqual(pad_local_ws.recv_ws_frame(s_right), (0x1, b"hello-wired"))

            # 16-bit extended masked client frame (>125 bytes)
            big_payload = ("studyos-ink-" * 40).encode("utf-8")
            s_left.sendall(_make_client_frame(big_payload, opcode=0x1))
            self.assertEqual(pad_local_ws.recv_ws_frame(s_right), (0x1, big_payload))
        finally:
            s_left.close()
            s_right.close()

    def test_local_pad_hub_live_host_and_pad_zero_latency_flow(self) -> None:
        httpd = ThreadingHTTPServer(("127.0.0.1", 0), study_server.StudyOSHandler)
        httpd.local_pad_hub = pad_local_ws.LocalPadHub()  # type: ignore[attr-defined]
        port = httpd.server_address[1]
        thread = threading.Thread(target=httpd.serve_forever, daemon=True)
        thread.start()

        host_sock: socket.socket | None = None
        pad_sock: socket.socket | None = None
        evil_sock: socket.socket | None = None
        try:
            # 1. Cross-Site WebSocket Hijacking must be rejected (403)
            evil_sock, evil_resp = _ws_connect(port, "/pad/local-ws?role=host", origin="https://evil.example")
            self.assertTrue(
                evil_resp.startswith(b"HTTP/1.0 403") or evil_resp.startswith(b"HTTP/1.1 403"),
                f"Expected 403 for untrusted Origin, got {evil_resp[:64]!r}",
            )
            evil_sock.close()
            evil_sock = None

            # 2. Connect trusted local Host
            host_sock, host_resp = _ws_connect(port, "/pad/local-ws?role=host", origin=f"http://127.0.0.1:{port}")
            self.assertIn(b"101 Switching Protocols", host_resp)
            _, leftover = host_resp.split(b"\r\n\r\n", 1)
            if not leftover:
                hello_host = json.loads(_read_server_text(host_sock))
                self.assertEqual(hello_host["type"], "hello")
                self.assertEqual(hello_host["role"], "host")
                self.assertTrue(hello_host["wired"])
                self.assertEqual(hello_host["peers"]["host"], 1)

            # 3. Connect trusted Pad from Study-OS Pad Workstation TWA origin (`https://studyos.no` over USB-C `adb reverse`)
            pad_sock, pad_resp = _ws_connect(port, "/pad/local-ws?role=pad", origin="https://studyos.no")
            self.assertIn(b"101 Switching Protocols", pad_resp)
            _, pad_leftover = pad_resp.split(b"\r\n\r\n", 1)
            if not pad_leftover:
                hello_pad = json.loads(_read_server_text(pad_sock))
                self.assertEqual(hello_pad["type"], "hello")
                self.assertEqual(hello_pad["role"], "pad")
                self.assertEqual(hello_pad["peers"], {"host": 1, "pad": 1})

            # Host receives presence broadcast announcing Pad joined
            pres = json.loads(_read_server_text(host_sock))
            self.assertEqual(pres["type"], "presence")
            self.assertEqual(pres["pad"], 1)

            # 4. Ping -> Pong latency check
            t0 = time.perf_counter()
            pad_sock.sendall(_make_client_frame(b"ping"))
            self.assertEqual(_read_server_text(pad_sock), "pong")
            self.assertLess(time.perf_counter() - t0, 0.25)

            # 5. Host sends context with questionMap + runStats -> Pad receives immediately
            ctx_msg = {
                "type": "context",
                "activeState": {
                    "questionId": "q-42",
                    "courseCode": "EXC 3420",
                    "index": 1,
                    "total": 4,
                    "questionMap": ["g", "r", "af", "u"],
                    "runStats": {"answered": 3, "passed": 1, "failed": 1, "aiCount": 1, "flagged": 1, "mode": "exam"},
                },
            }
            host_sock.sendall(_make_client_frame(json.dumps(ctx_msg).encode("utf-8")))
            got_ctx = json.loads(_read_server_text(pad_sock))
            self.assertEqual(got_ctx["type"], "context")
            self.assertEqual(got_ctx["activeState"]["questionMap"], ["g", "r", "af", "u"])

            # 6. Pad sends `jump_to` action + ink stroke -> Host receives both
            jump_msg = {"type": "action", "action": {"type": "jump_to", "index": 3}}
            pad_sock.sendall(_make_client_frame(json.dumps(jump_msg).encode("utf-8")))
            got_jump = json.loads(_read_server_text(host_sock))
            self.assertEqual(got_jump, jump_msg)

            ink_start = {
                "type": "ink_start",
                "qKey": "EXC 3420:q-42",
                "stroke": {"id": "s1", "tool": "pen", "color": "#0f172a", "size": 3.2, "pts": [[10, 20, 0.5]]},
            }
            ink_end = {"type": "ink_end", "qKey": "EXC 3420:q-42", "strokeId": "s1"}
            pad_sock.sendall(_make_client_frame(json.dumps(ink_start).encode("utf-8")))
            self.assertEqual(json.loads(_read_server_text(host_sock))["type"], "ink_start")
            pad_sock.sendall(_make_client_frame(json.dumps(ink_end).encode("utf-8")))
            self.assertEqual(json.loads(_read_server_text(host_sock))["type"], "ink_end")

            # 7. Check HTTP status endpoint sees live peers
            with urllib.request.urlopen(f"http://127.0.0.1:{port}/api/pad/usb-status", timeout=3.0) as resp:
                status_data = json.loads(resp.read().decode("utf-8"))
            self.assertTrue(status_data["ok"])
            self.assertEqual(status_data["localPeers"], {"host": 1, "pad": 1})
            self.assertEqual(status_data["wiredUrl"], f"http://127.0.0.1:{port}/snap.html?wired=1")
        finally:
            for s in (evil_sock, pad_sock, host_sock):
                if s is not None:
                    try:
                        s.close()
                    except OSError:
                        pass
            httpd.shutdown()
            httpd.server_close()

    def test_list_adb_devices_prioritizes_usb_over_wifi(self) -> None:
        fake_output = (
            "List of devices attached\n"
            "100.95.114.75:5555     device product:umi model:Xiaomi_Pad_8 device:umi transport_id:4\n"
            "904b4f7a               device usb:1-1 product:umi model:Xiaomi_Pad_8 device:umi transport_id:2\n"
            "deadbeef               unauthorized usb:1-2\n"
        )
        with mock.patch.object(pad_local_ws, "_run_adb", return_value=(0, fake_output, "")):
            devs = pad_local_ws.list_adb_devices(adb="/usr/local/bin/adb")
        self.assertEqual(len(devs), 2)
        self.assertEqual(devs[0]["serial"], "904b4f7a")
        self.assertTrue(devs[0]["isUsb"])
        self.assertEqual(devs[0]["transport"], "usb")
        self.assertEqual(devs[0]["model"], "Xiaomi Pad 8")
        self.assertEqual(devs[1]["serial"], "100.95.114.75:5555")
        self.assertFalse(devs[1]["isUsb"])
        self.assertEqual(devs[1]["transport"], "wifi-adb")


if __name__ == "__main__":
    unittest.main()
