# 試験の見張り: 裏に回ったあと、画面側の返事がすぐに途切れて3.5秒たったら(固まったら)、WebKit の中で何を待っているかを写し取る。
#   使い方: python3 watch.py <シミュレーターの番号> <出力先>
import glob, json, os, subprocess, sys, time

phone, out = sys.argv[1], sys.argv[2]
docs = ''


def find():  # アプリの置き場所(入れ直されると変わる)
    r = subprocess.run(['xcrun', 'simctl', 'get_app_container', phone, 'app.manabi.study', 'data'], capture_output=True, text=True)
    return r.stdout.strip() + '/Documents' if r.returncode == 0 and r.stdout.strip() else ''


taken = {}
tick = 0
while True:
    time.sleep(0.7)
    if time.time() - tick > 5:  # 混み具合も残す(固まりが機械のせいかを見分けるため)
        tick = time.time()
        with open(out + '/load.txt', 'a') as f: f.write(time.strftime('%H:%M:%S', time.gmtime()) + ' %.0f\n' % os.getloadavg()[0])
    if not os.path.isdir(docs):
        docs = find()
        if not docs: time.sleep(3); continue
    try:
        files = sorted(glob.glob(docs + '/bg-*.json'), key=os.path.getmtime)
        if not files: continue
        d = json.load(open(files[-1])); log = d['log']; name = d['case']
    except Exception: continue
    i = max((k for k, x in enumerate(log) if x[1] == 'away'), default=-1)
    if i < 0 or 'none' in name: continue
    rest = log[i + 1:]
    if any(x[1] == 'back' for x in rest): continue
    now = time.time() - log[i][2]
    last = max([x[0] / 1000 for x in rest if x[1] in ('st', 'pause', 'playing', 'hidden', 'ok', 'pg')] or [0])
    if now - last < 3.5 or last > 3.5 or now > 45: continue  # 流れている途中の途切れ(機械の重さ)は数えない
    key = (name, log[i][2]); taken[key] = taken.get(key, 0) + 1
    if taken[key] > 2: continue
    with open(f'{out}/stall.txt', 'a') as f:
        f.write(f'{name} 裏に回って {now:.1f}秒 返事なし {now - last:.1f}秒 {os.getloadavg()}\n')
    jobs = []
    os.system(f"ps -Ao %cpu,state,comm -r | head -8 >> '{out}/stall.txt'")
    for proc, find_ in (('WebContent', 'com.apple.WebKit.WebContent'), ('GPU', 'com.apple.WebKit.GPU'), ('App', 'Manabi.app/Manabi'), ('Media', 'mediaplaybackd|mediaserverd|audiomxd')):
        pids = subprocess.run(['pgrep', '-f', find_], capture_output=True, text=True).stdout.split()
        for p in pids[-2:]:
            jobs.append(subprocess.Popen(['sudo', '-n', 'sample', p, '1', '10', '-mayDie', '-file', f'{out}/sample-{name}-{log[i][2] % 10000}-{taken[key]}-{proc}-{p}.txt'],
                                         stdout=subprocess.DEVNULL, stderr=open(f'{out}/stall-err.txt', 'a')))
    for j in jobs:
        try: j.wait(20)
        except Exception: j.kill()
