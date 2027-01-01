#!/usr/bin/env python3
"""Drives the built preview in headless Chromium (software WebGL) on a phone-sized viewport."""
import subprocess, time, json, sys
from playwright.sync_api import sync_playwright
server = subprocess.Popen(['node', 'scripts/serve.mjs', '4199'], stdout=subprocess.DEVNULL)
time.sleep(1)
res, errors = {}, []
try:
    with sync_playwright() as p:
        b = p.chromium.launch(args=['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'])
        pg = b.new_page(viewport={'width': 390, 'height': 844})
        pg.on('pageerror', lambda e: errors.append(str(e)))
        pg.on('console', lambda m: m.type == 'error' and errors.append(m.text))
        pg.goto('http://localhost:4199/', wait_until='load')
        res['title'] = pg.title()
        res['horizontal_overflow'] = pg.evaluate('document.documentElement.scrollWidth > innerWidth')
        time.sleep(2)
        res['video'] = pg.evaluate("(()=>{const v=document.querySelector('video');return {ready:v.readyState,duration:v.duration,w:v.videoWidth,h:v.videoHeight,canH264:v.canPlayType('video/mp4; codecs=\"avc1.64001f\"'),error:v.error&&v.error.code}})()")
        pg.screenshot(path='reports/preview_film.png')
        pg.get_by_role('tab', name='Live 3D').click()
        pg.wait_for_function("!document.body.innerText.includes('Composing')", timeout=90000)
        pg.get_by_role('button', name='Debug').click()
        pg.get_by_label('Quality').select_option('medium')
        def seek(t):
            pg.get_by_label('Timeline').evaluate("(el,t)=>{const set=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set;set.call(el,t);el.dispatchEvent(new Event('input',{bubbles:true}))}", t)
        for t in (9, 20, 29):
            seek(t); time.sleep(4)
            pg.screenshot(path=f'reports/preview_live_{t}s.png')
        res['debug'] = pg.locator('pre').inner_text()
        seek(5)
        pg.get_by_role('button', name='Play', exact=True).last.click(); time.sleep(4)
        t1 = float(pg.get_by_label('Timeline').input_value())
        pg.get_by_role('button', name='Pause', exact=True).click(); time.sleep(1.5)
        t2 = float(pg.get_by_label('Timeline').input_value()); time.sleep(1.5)
        res['play_advanced'] = t1 > 5.1
        res['pause_holds'] = abs(float(pg.get_by_label('Timeline').input_value()) - t2) < 0.01
        pg.get_by_role('button', name='Restart').click(); time.sleep(0.4)
        res['restart'] = float(pg.get_by_label('Timeline').input_value()) < t2
        b.close()
finally:
    server.terminate()
res['errors'] = errors[:8]
json.dump(res, open('reports/preview_smoke.json', 'w'), indent=2)
print(json.dumps(res, indent=1))
