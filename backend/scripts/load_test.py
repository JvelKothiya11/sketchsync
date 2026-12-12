import argparse
import asyncio
import statistics
import time
import uuid

import httpx
import websockets
from pycrdt import Doc, Map

MSG_SYNC = 0
MSG_UPDATE = 1


def percentile(sorted_values: list[float], pct: float) -> float:
    if not sorted_values:
        return 0.0
    idx = min(len(sorted_values) - 1, int(round((pct / 100.0) * (len(sorted_values) - 1))))
    return sorted_values[idx]


async def run_load_test(base_url: str, num_clients: int, num_updates: int) -> None:
    ws_base = base_url.replace("http://", "ws://").replace("https://", "wss://")
    email = f"load-{uuid.uuid4().hex[:8]}@example.com"
    password = "LoadTestPassword123"

    async with httpx.AsyncClient(base_url=base_url, timeout=15.0) as http:
        reg = await http.post(
            "/auth/register",
            json={"email": email, "password": password, "display_name": "Load Tester"},
        )
        reg.raise_for_status()

        login = await http.post("/auth/login", json={"email": email, "password": password})
        login.raise_for_status()
        token = login.json()["access_token"]
        headers = {"Authorization": f"Bearer {token}"}

        board_res = await http.post("/boards", json={"title": "Load Test Board"}, headers=headers)
        board_res.raise_for_status()
        board_id = board_res.json()["id"]

    ws_url = f"{ws_base}/ws/boards/{board_id}?token={token}"
    latencies_ms: list[float] = []
    receivers = num_clients - 1
    seen_counts = [0] * receivers
    done_event = asyncio.Event()
    expected_per_receiver = num_updates
    total_expected = receivers * expected_per_receiver

    async def client_loop(idx: int, ready_queue: asyncio.Queue[int]) -> None:
        doc = Doc()
        doc["elements"] = Map()
        async with websockets.connect(ws_url, max_size=2**20) as ws:
            initial = await ws.recv()
            assert isinstance(initial, bytes) and initial[0] == MSG_SYNC
            doc.apply_update(initial[1:])
            await ready_queue.put(idx)

            while seen_counts[idx] < expected_per_receiver:
                raw = await ws.recv()
                if not isinstance(raw, bytes) or raw[0] != MSG_UPDATE:
                    continue
                recv_ns = time.perf_counter_ns()
                temp = Doc()
                temp["elements"] = temp_map = Map()
                temp.apply_update(raw[1:])
                for key in temp_map.keys():
                    if ":" in str(key):
                        sent_ns = int(str(key).split(":", 1)[1])
                        latencies_ms.append((recv_ns - sent_ns) / 1_000_000)
                        seen_counts[idx] += 1
                if len(latencies_ms) >= total_expected:
                    done_event.set()

    ready_queue: asyncio.Queue[int] = asyncio.Queue()
    tasks = [asyncio.create_task(client_loop(i, ready_queue)) for i in range(receivers)]

    try:
        for _ in range(receivers):
            await ready_queue.get()

        # Connect sender as the Nth client in the room
        async with websockets.connect(ws_url, max_size=2**20) as sender_ws:
            initial = await sender_ws.recv()
            assert isinstance(initial, bytes) and initial[0] == MSG_SYNC

            sender_doc = Doc()
            sender_doc["elements"] = sender_map = Map()

            start_wall = time.perf_counter()
            for i in range(num_updates):
                state_vec = sender_doc.get_state()
                sent_ns = time.perf_counter_ns()
                sender_map[f"load-{i}:{sent_ns}"] = {"type": "pen", "x": i, "y": i}
                delta = sender_doc.get_update(state_vec)
                await sender_ws.send(bytes([MSG_UPDATE]) + delta)
                await asyncio.sleep(0.02)

            await asyncio.wait_for(done_event.wait(), timeout=20.0)
            elapsed = time.perf_counter() - start_wall
    finally:
        done_event.set()
        for task in tasks:
            task.cancel()
        await asyncio.gather(*tasks, return_exceptions=True)

        async with httpx.AsyncClient(base_url=base_url, timeout=10.0) as http:
            await http.delete(f"/boards/{board_id}", headers={"Authorization": f"Bearer {token}"})

    latencies_ms.sort()
    print(f"Clients connected : {num_clients}")
    print(f"Updates published : {num_updates}")
    print(f"Deliveries total  : {len(latencies_ms)} / {total_expected}")
    print(f"Elapsed           : {elapsed:.2f} s")
    print(f"p50 latency       : {statistics.median(latencies_ms):.2f} ms")
    print(f"p95 latency       : {percentile(latencies_ms, 95):.2f} ms")
    print(f"p99 latency       : {percentile(latencies_ms, 99):.2f} ms")
    print(f"Max latency       : {latencies_ms[-1]:.2f} ms")


def main() -> None:
    parser = argparse.ArgumentParser(description="SketchSync WebSocket load test")
    parser.add_argument("--base-url", default="http://127.0.0.1:8000")
    parser.add_argument("--clients", type=int, default=50)
    parser.add_argument("--updates", type=int, default=30)
    args = parser.parse_args()
    asyncio.run(run_load_test(args.base_url, args.clients, args.updates))


if __name__ == "__main__":
    main()