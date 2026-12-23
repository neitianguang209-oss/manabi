#if SELFTEST
import UIKit
import WebKit

/// クラウドの iPhone シミュレーターで「裏に回しても・画面を切っても流れつづけるか」を測る部品(本番のアプリには入らない)。
/// 試す中身は名前で決まる: 動画の出どころ-やり方-裏への回し方(例 hls-js-home / yt-js-lock)。
/// やり方: none=何もしない / js・now・fg・skip=Keep.swift のやり方 / web=画面の台本だけで押し直す / next=js で、裏にいるあいだに次の動画へ進む
@MainActor
enum BgTest {
    static let name = ProcessInfo.processInfo.environment["MN_CASE"] ?? "hls-js-home"
    private static let part = name.split(separator: "-").map(String.init)
    private static let relay = Relay()

    static let label: UILabel = {
        let l = UILabel(frame: CGRect(x: 20, y: 70, width: 300, height: 30))
        l.text = "準備中"
        return l
    }()

    static func got(_ b: [String: Any], _ keep: Keep) {
        let v = b["v"] as? [Any] ?? []
        if v.first as? String == "ready" { label.text = "READY" }
        if v.first as? String == "error" { label.text = "ERROR" }
        relay.keep = keep
        keep.testNote(v)
    }

    static func write(_ log: [[Any]]) {
        let d = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0].appendingPathComponent("bg-\(name).json")
        let o: [String: Any] = ["case": name, "ios": UIDevice.current.systemVersion, "log": log]
        guard JSONSerialization.isValidJSONObject(o) else { return }
        try? JSONSerialization.data(withJSONObject: o).write(to: d)
    }

    /// だれが動画を止めた・流したか(台本からの呼び出し)を記録する
    static func prepare(_ c: WKUserContentController) {
        guard html != nil else { return }
        let js = """
        (() => {
          const say = (k) => { try { webkit.messageHandlers.t.postMessage(['js-' + k, document.hidden ? 1 : 0, (new Error().stack || '').split('\\n').slice(1, 4).map((x) => x.replace(/https?:[^ ]*\\//, '').slice(0, 50)).join(' | ')]); } catch {} };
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
        let hls = "https://devstreaming-cdn.apple.com/videos/streaming/examples/bipbop_4x3/bipbop_4x3_variant.m3u8"
        return """
        <!doctype html><html lang="ja"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="referrer" content="strict-origin-when-cross-origin"></head>
        <body style="margin:0;background:#f8f7f2"><div style="height:120px"></div><div id="p"></div>
        <script>
        const SRC = '\(part[0])', WAY = '\(part[1])', HLS = '\(hls)';
        const mn = (m) => { try { webkit.messageHandlers.mn.postMessage(m).catch(() => {}); } catch {} };
        const tell = (...v) => mn({ t: 'test', v });
        let ready = false, press = () => {}, pos = () => -1, next = () => {};
        const go = () => {
          if (ready) return;
          ready = true;
          mn({ t: 'keep', on: WAY !== 'none' && WAY !== 'web', plan: { ways: [WAY === 'next' ? 'js' : WAY] } });
          tell('ready');
          setInterval(() => tell('pos', Math.round(pos() * 10) / 10, document.hidden ? 1 : 0), 2000);
        };
        if (WAY === 'next') document.addEventListener('visibilitychange', () => { if (document.hidden) setTimeout(next, 6000); });
        const nudge = (on) => setTimeout(() => { if (!on()) { tell('nudge'); mn({ t: 'play' }); } }, 2500);
        if (WAY === 'web') document.addEventListener('visibilitychange', () => { if (document.hidden) [0, 250, 800, 2000].forEach((ms) => setTimeout(() => { tell('web', ms); press(); }, ms)); });
        if (SRC === 'yt') {
          let p;
          window.onYouTubeIframeAPIReady = () => {
            p = new YT.Player('p', { host: 'https://www.youtube.com', width: '100%', height: '230', videoId: 'M7lc1UVf-VE', playerVars: { playsinline: 1, rel: 0, autoplay: 0, origin: location.origin }, events: {
              onReady: () => { press = () => p.playVideo(); pos = () => p.getCurrentTime(); next = () => { tell('next'); p.seekTo(p.getDuration() - 3, true); }; p.setPlaybackRate(1.5); p.playVideo(); setTimeout(() => { if (!ready) { tell('error', 'slow', p.getPlayerState()); } }, 25000); },
              onStateChange: (e) => { tell('state', e.data); if (e.data === 0 && WAY === 'next') { p.loadVideoById({ videoId: 'aqz-KE-bpKQ', startSeconds: 0 }); nudge(() => p.getPlayerState() === 1); } if (e.data === 1) setTimeout(() => { if (p.getPlayerState() !== 1) return; tell('able', String(p.getVideoData()?.backgroundable)); go(); }, 2500); },
              onError: (e) => tell('error', e.data),
            } });
          };
          const s = document.createElement('script'); s.src = 'https://www.youtube.com/iframe_api'; s.onerror = () => tell('error', 'api'); document.head.appendChild(s);
        } else {
          const f = document.createElement('iframe');
          f.allow = 'autoplay; picture-in-picture';
          f.style = 'width:100%;height:240px;border:0';
          f.srcdoc = `<body style="margin:0"><video playsinline controls autoplay src="${HLS}" style="width:100%"></video>`;
          f.onload = () => {
            const v = f.contentDocument.querySelector('video');
            press = () => v.play().catch((e) => tell('web-no', e.name));
            pos = () => v.currentTime;
            next = () => { tell('next'); v.src = HLS + '?2'; v.play().then(() => tell('next-ok'), (e) => tell('next-no', e.name)); nudge(() => !v.paused); };
            v.addEventListener('playing', () => setTimeout(go, 2000));
            v.addEventListener('error', () => tell('error', v.error?.code));
            v.play().catch((e) => tell('start-no', e.name));
            if (!v.paused && v.readyState > 2) setTimeout(go, 2000);
          };
          document.getElementById('p').replaceWith(f);
        }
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
