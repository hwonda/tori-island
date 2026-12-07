# Usage: ELEVENLABS_API_KEY=... python3 -I el_gen.py <plan.json> <outdir>
# plan: [{"id","kind":"sfx"|"music","prompt","seconds","loop"?,"influence"?}]
import json, os, sys, urllib.request, urllib.error, time
KEY = os.environ["ELEVENLABS_API_KEY"]
plan, out = json.load(open(sys.argv[1])), sys.argv[2]
man_path = os.path.join(out, "manifest.json")
man = json.load(open(man_path)) if os.path.exists(man_path) else {}

def post(url, body):
    req = urllib.request.Request(url, data=json.dumps(body).encode(), method="POST",
        headers={"xi-api-key": KEY, "Content-Type": "application/json", "Accept": "audio/mpeg"})
    with urllib.request.urlopen(req, timeout=300) as r:
        return r.read()

for p in plan:
    path = os.path.join(out, p["path"])
    if os.path.exists(path) and os.path.getsize(path) > 1000:
        print("skip", p["path"]); continue
    os.makedirs(os.path.dirname(path), exist_ok=True)
    t = time.time()
    try:
        if p["kind"] == "music":
            data = post("https://api.elevenlabs.io/v1/music?output_format=mp3_44100_128",
                        {"prompt": p["prompt"], "music_length_ms": int(p["seconds"] * 1000), "force_instrumental": True})
        else:
            body = {"text": p["prompt"], "duration_seconds": p["seconds"], "prompt_influence": p.get("influence", 0.45)}
            if p.get("loop"): body["loop"] = True; body["model_id"] = "eleven_text_to_sound_v2"
            try:
                data = post("https://api.elevenlabs.io/v1/sound-generation?output_format=mp3_44100_128", body)
            except urllib.error.HTTPError as e:
                if p.get("loop") and e.code in (400, 422):
                    body.pop("loop"); body.pop("model_id")
                    data = post("https://api.elevenlabs.io/v1/sound-generation?output_format=mp3_44100_128", body)
                else:
                    raise
    except urllib.error.HTTPError as e:
        msg = e.read().decode(errors="replace")[:300]
        print("FAIL", p["path"], e.code, msg)
        if e.code in (401, 402) or "quota" in msg or "credits" in msg:
            break
        continue
    open(path, "wb").write(data)
    man[p["path"]] = {k: p[k] for k in ("kind", "prompt", "seconds") if k in p} | {"loop": bool(p.get("loop"))}
    json.dump(man, open(man_path, "w"), ensure_ascii=False, indent=1)
    print("ok", p["path"], len(data), f"{time.time()-t:.1f}s", flush=True)
