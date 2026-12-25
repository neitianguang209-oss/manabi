#if SELFTEST
import UIKit
import WebKit

/// クラウドの iPhone シミュレーターで「裏に回しても・画面を切っても流れつづけるか」を測る部品(本番のアプリには入らない)。
/// 動画は Apple の見本(YouTube は、クラウドからだと断られて流れない)。試す中身は名前で決まる: hls-やり方-裏への回し方(例 hls-all-lock)。
/// やり方: none=何もしない / page・js・now・fg・skip=Keep.swift のやり方を1つだけ / all=本番と同じ / always=無音の音をずっと
///  seen=画面が切れて止まった瞬間に、まなびの画面が「見ながら止めた」と取り違えて知らせてくる(受けずに流れつづけるはず)
///  next=裏で次の動画へ進む / stop=裏で止めて、止めたまま戻る / again=裏で止めて31秒おいて流す / nap=again を無音の音なしで / card=ロック画面の ❚❚ と ▶ を押す
///  loop=本番と同じやり方で、裏に回して戻すのを何度もくり返す(まれに固まるのを数える)
@MainActor
enum BgTest {
    static let name = ProcessInfo.processInfo.environment["MN_CASE"] ?? "hls-all-home"
    private static let part = name.split(separator: "-").map(String.init)
    private static let relay = Relay()

    /// 本番と同じ作戦(src/native.js の PLAN)
    private static let plan = "{ways:['page','js'],steady:1.5,linger:1200,silent:1}"
    private static let plans = [
        "none": "null", "page": "{ways:['page'],silent:0}", "js": "{ways:['js'],silent:0}", "nap": "{ways:['page','js'],silent:0}",
        "always": "{ways:['page','js'],silent:2}", "now": "{ways:['now'],silent:0}", "fg": "{ways:['fg'],silent:0}", "skip": "{ways:['skip'],silent:0}",
    ]

    static let label: UILabel = {
        let l = UILabel(frame: CGRect(x: 20, y: 70, width: 300, height: 30))
        l.text = "準備中"
        return l
    }()

    static func got(_ b: [String: Any], _ keep: Keep) {
        let v = b["v"] as? [Any] ?? []
        if v.first as? String == "ready" { // ここまでの記録(前の試験の分も残っている)は捨てる
            _ = keep.takeLog()
            label.text = "READY"
        }
        if v.first as? String == "error" { label.text = "ERROR" }
        if v.first as? String == "after", (v[1] as? NSNumber)?.intValue == 3000 { label.text = "BACK" } // 戻って3秒後の返事が届いた
        relay.keep = keep
        keep.testNote(v)
    }

    static func write(_ log: [[Any]]) {
        if let l = log.last, l.count > 1, l[1] as? String == "away" { label.text = "READY" }
        let d = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0].appendingPathComponent("bg-\(name).json")
        let o: [String: Any] = ["case": name, "ios": UIDevice.current.systemVersion, "log": log]
        guard JSONSerialization.isValidJSONObject(o) else { return }
        try? JSONSerialization.data(withJSONObject: o).write(to: d)
    }

    /// だれが動画を止めた・流したか(画面の台本からの呼び出し)を記録する
    static func prepare(_ c: WKUserContentController) {
        guard html != nil else { return }
        let js = """
        (() => {
          const say = (k) => { try { webkit.messageHandlers.t.postMessage(['js-' + k, document.hidden ? 1 : 0]); } catch {} };
          for (const k of ['play', 'pause']) {
            const o = HTMLMediaElement.prototype[k];
            HTMLMediaElement.prototype[k] = function () { say(k); return o.apply(this, arguments); };
          }
        })();
        """
        c.addUserScript(WKUserScript(source: js, injectionTime: .atDocumentStart, forMainFrameOnly: false))
        c.add(relay, name: "t")
    }

    static var html: String? {
        guard CommandLine.arguments.contains("-bgtest"), part.count >= 3 else { return nil }
        let way = part[1]
        return """
        <!doctype html><html lang="ja"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
        <body style="margin:0;background:#f8f7f2"><div style="height:120px"></div><div id="p"></div>
        <script>
        const WAY = '\(way)', PLAN = \(plans[way] ?? plan), HLS = 'https://devstreaming-cdn.apple.com/videos/streaming/examples/bipbop_4x3/bipbop_4x3_variant.m3u8';
        const mn = (m) => { try { webkit.messageHandlers.mn.postMessage(m).catch(() => {}); } catch {} };
        const tell = (...v) => mn({ t: 'test', v });
        const at = (ms, f) => setTimeout(f, ms);
        const f = document.createElement('iframe');
        f.allow = 'autoplay; picture-in-picture';
        f.style = 'width:100%;height:240px;border:0';
        f.srcdoc = `<body style="margin:0"><video playsinline controls autoplay src="${HLS}" style="width:100%"></video>`;
        f.onload = () => {
          const v = f.contentDocument.querySelector('video');
          const press = (k) => v.play().then(() => tell(k + '-ok'), (e) => tell(k + '-no', e.name));
          const halt = () => { tell('stop'); v.pause(); };
          let ready = false;
          const go = () => {
            if (ready) return;
            ready = true;
            mn(PLAN ? { t: 'keep', on: true, plan: PLAN } : { t: 'keep', on: false });
            tell('ready');
            setInterval(() => tell('pos', Math.round(v.currentTime * 10) / 10, v.paused ? 1 : 0, document.hidden ? 1 : 0), 2000);
          };
          document.addEventListener('visibilitychange', () => {
            tell(document.hidden ? 'HIDDEN' : 'SHOWN', v.paused ? 1 : 0);
            if (!document.hidden) { [300, 1000, 3000].forEach((ms) => at(ms, () => tell('after', ms, v.paused ? 1 : 0, Math.round(v.currentTime * 10) / 10))); return; }
            if (WAY === 'next') {
              at(5000, () => { tell('seek'); v.currentTime = v.duration - 14; });
              v.addEventListener('ended', () => { tell('next'); v.src = HLS + '?2'; press('next'); }, { once: true });
            }
            if (WAY === 'stop') at(6000, halt);
            if (WAY === 'again' || WAY === 'nap') { at(5000, halt); at(36000, () => { tell('again'); press('again'); }); }
          });
          // まなびのプレーヤー(src/player.js)と同じ: 見えているのに止まったままなら、頼みを取り下げる
          let seen = 0;
          const seenStop = () => { clearTimeout(seen); seen = at(WAY === 'seen' ? 0 : 3000, () => { if (ready && PLAN && v.paused && !document.hidden) { tell('off'); mn({ t: 'keep', on: false, seen: true }); } }); };
          v.addEventListener('pause', seenStop);
          document.addEventListener('visibilitychange', () => { if (!document.hidden) seenStop(); });
          v.addEventListener('playing', () => { clearTimeout(seen); at(2000, go); });
          v.addEventListener('error', () => tell('error', v.error?.code));
          press('start');
          if (!v.paused && v.readyState > 2) at(2000, go);
        };
        document.getElementById('p').replaceWith(f);
        </script></body></html>
        """
    }

    final class Relay: NSObject, WKScriptMessageHandler {
        weak var keep: Keep?
        func userContentController(_ c: WKUserContentController, didReceive m: WKScriptMessage) {
            if let a = m.body as? [Any] { keep?.testNote(a) }
        }
    }
}
#endif
