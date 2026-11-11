import json
from pathlib import Path

from playwright.sync_api import sync_playwright


root = Path(__file__).resolve().parent.parent
with sync_playwright() as playwright:
    browser = playwright.chromium.launch(
        headless=True,
        executable_path="C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
    )
    page = browser.new_page()
    page.goto(root.joinpath("index.html").as_uri(), wait_until="networkidle")
    report = page.evaluate('''() => eval("CAVES.map(cave => { const songs = SONGS.filter(song => song.bpm >= cave.min && song.bpm <= cave.max); const voices = {}; songs.forEach(song => { voices[song.inst] = (voices[song.inst] || 0) + 1; }); return { name:cave.name, range:cave.range, count:songs.length, voices, names:songs.map(song => song.name) }; })")''')
    print(json.dumps(report, ensure_ascii=False, indent=2))
    browser.close()
