import AVFoundation
import UIKit
import WebKit

/// 画面を切っても・ほかのアプリに移っても、YouTube を流しつづけるための部品。
///
/// iPhone は、アプリが裏に回った瞬間に動画を1回止める(WebKit の MediaSessionManageriOS が「中断」を送る)。
/// 止めたあとに ▶ を押し直すのは許されているので、止まったのを見てすぐ押し直す。
/// 押すのはウェブの台本からではなく、アプリの側から行う。ウェブの台本からだと
/// 「見えていない画面が勝手に音を出した」とみなされて断られることがあるが(2026-09 の WebKit の変更)、
/// アプリの側から動かすと「人が押した」扱いになる。
///
/// 流しつづけるのは、まなびの画面が「自分の Premium が届いていて、いま流している」と知らせてきたときだけ。
/// YouTube の側が裏での再生を断れば、そのまま止まる(見えているふりはしない)。
@MainActor
final class Keep: NSObject {
    static let world = WKContentWorld.world(name: "manabi")

    private weak var web: WKWebView?
    private var frames: [WKFrameInfo] = [] // YouTube の枠

    // まなびの画面から変えられる作戦(アプリを入れ直さなくても直せるように)
    private(set) var on = false
    private var ways = ["js"]
    private var waits: [Double] = [0, 0.12, 0.35, 0.8, 1.6, 3, 5, 8] // 止まっていないか見る間(秒)
    private var steady = 1.5 // これだけ流れつづけたら落ち着いたとみなす。そのあとに止まったのは、本人が止めたもの
    private var linger = 15.0 * 60 // 裏で止めたあと、ロック画面の ▶ を待って起きておく長さ(秒)
    private var silent = true // 次の動画の読み込み中などに、アプリごと眠らされないようにする無音の音

    // 枠から届く知らせで分かる、いまの様子
    private var playing = false
    private var pausedAt = Date.distantPast

    private var awayAt: Date?
    private var turn = 0
    private var watching = false // 裏で見回っているところ
    private var settled = false
    private var quiet = false // 裏に回る前から止まっていた(自分で止めた・次の動画を読み込み中)。勝手には流さない
    private var playingSince: Date?
    private var lastPlay = Date()
    private var presses = 0
    private var task = UIBackgroundTaskIdentifier.invalid
    private var hush: AVAudioPlayer?

    // どうなったかの記録(題や住所は入れない)。次に開いたとき、まなびの画面が受け取る
    private var log: [[Any]] = []
    private var saved = Date.distantPast
    private static let store = "keep.log"

    init(web: WKWebView) {
        super.init()
        self.web = web
        log = UserDefaults.standard.array(forKey: Keep.store) as? [[Any]] ?? []
        let n = NotificationCenter.default
        n.addObserver(self, selector: #selector(leaving), name: UIApplication.willResignActiveNotification, object: nil)
        n.addObserver(self, selector: #selector(away), name: UIScene.didEnterBackgroundNotification, object: nil)
        n.addObserver(self, selector: #selector(away), name: UIApplication.didEnterBackgroundNotification, object: nil)
        n.addObserver(self, selector: #selector(back), name: UIApplication.willEnterForegroundNotification, object: nil)
        n.addObserver(self, selector: #selector(active), name: UIApplication.didBecomeActiveNotification, object: nil)
        n.addObserver(self, selector: #selector(locked), name: UIApplication.protectedDataWillBecomeUnavailableNotification, object: nil)
        n.addObserver(self, selector: #selector(sound(_:)), name: AVAudioSession.interruptionNotification, object: nil)
    }

    // MARK: まなびの画面からの頼みごと

    func set(_ b: [String: Any]) {
        on = b["on"] as? Bool ?? false
        if let p = b["plan"] as? [String: Any] {
            if let v = p["ways"] as? [String] { ways = v }
            if let v = p["waits"] as? [Double], v.count <= 30 { waits = v }
            if let v = p["steady"] as? Double { steady = v }
            if let v = p["linger"] as? Double { linger = min(v, 3600) }
            if let v = p["silent"] as? Bool { silent = v }
        }
        Stay.on = on && ways.contains("skip")
        if on { watch() } else {
            if awayAt != nil { note("off") }
            watching = false
            rest()
        }
    }

    /// いま ▶ を押す(次の動画が裏で始まらないときなど)
    func play() { press("ask") }

    /// 端末の都合で中身が止められた(記録だけ残す)
    func died() {
        note("died", [awayAt == nil ? 0 : 1])
        frames = []
        playing = false
    }

    func takeLog() -> [[Any]] {
        let l = log
        log = []
        save(force: true)
        return l
    }

    // MARK: 裏に回る・戻る

    @objc private func leaving() {
        if on, silent { hushOn() }
    }

    @objc private func away() {
        guard awayAt == nil else { return }
        turn += 1
        awayAt = Date()
        settled = false
        playingSince = nil
        lastPlay = Date()
        presses = 0
        quiet = !playing && Date().timeIntervalSince(pausedAt) > 0.5
        if log.count > 400 { log.removeFirst(log.count - 400) }
        note("away", [Int(Date().timeIntervalSince1970), on ? 1 : 0, quiet ? 1 : 0, Stay.skipped, UIApplication.shared.isProtectedDataAvailable ? 0 : 1])
        guard on else { return }
        if ways.contains("fg") { wake() }
        let t = turn
        for w in waits { after(w) { [weak self] in if self?.turn == t { self?.check("t") } } }
        watch()
    }

    /// 裏での見回りを始める(眠らされないようにしてから)
    private func watch() {
        guard on, awayAt != nil, !watching else { return }
        watching = true
        lastPlay = Date()
        rest(task: true)
        task = UIApplication.shared.beginBackgroundTask(withName: "keep") { [weak self] in
            self?.note("expire")
            self?.rest(task: true)
        }
        if silent { hushOn() }
        tick(turn)
    }

    @objc private func back() {
        guard awayAt != nil else { return }
        note("back")
        turn += 1
        watching = false
        awayAt = nil
        save(force: true)
        after(1) { [weak self] in if self?.awayAt == nil { self?.rest() } }
    }

    @objc private func active() {
        if awayAt == nil { after(1) { [weak self] in if self?.awayAt == nil, UIApplication.shared.applicationState == .active { self?.rest() } } }
    }

    @objc private func locked() { if awayAt != nil { note("lock") } }

    @objc private func sound(_ n: Notification) {
        if awayAt != nil { note("int", [n.userInfo?[AVAudioSessionInterruptionTypeKey] as? Int ?? -1]) }
    }

    // MARK: 流れているかを見て、止まっていたら押す

    private func check(_ why: String) {
        ask { [weak self] s in
            guard let self, self.awayAt != nil, self.on else { return }
            self.look(s)
            if s.paused, !s.ended, !self.settled, !self.quiet { self.press(why) }
        }
    }

    private struct State {
        var paused = true, ended = false, raw: [Any] = []
    }

    /// 枠の中の動画の様子
    private func ask(_ done: @escaping (State) -> Void) {
        guard let web else { return }
        for f in frames {
            web.evaluateJavaScript("window.__mn?__mn.st():[]", in: f, in: Keep.world) { [weak self] r in
                switch r {
                case .success(let v):
                    guard let a = v as? [Any], a.count >= 5 else { return }
                    let n = a.map { ($0 as? NSNumber)?.doubleValue ?? 0 }
                    done(State(paused: n[0] != 0, ended: n[4] != 0, raw: a))
                case .failure(let e): self?.drop(f, e)
                }
            }
        }
    }

    private func look(_ s: State) {
        let now = Date()
        if s.paused { playingSince = nil } else {
            lastPlay = now
            quiet = false
            if playingSince == nil { playingSince = now }
            if let p = playingSince, now.timeIntervalSince(p) >= steady { settled = true }
        }
    }

    private func press(_ why: String) {
        guard let web else { return }
        presses += 1
        if presses > 40 { return }
        if ways.contains("now") { return pressNow(why) }
        guard ways.contains("js") else { return }
        for f in frames {
            web.evaluateJavaScript("window.__mn?__mn.play():'gone'", in: f, in: Keep.world) { [weak self] r in
                switch r {
                case .success(let v): self?.note("press", [why, v as? String ?? ""])
                case .failure(let e): self?.drop(f, e)
                }
            }
        }
    }

    /// 別の押し方: WebKit に「いま鳴っているもの」を流させる(iOS 18 から)
    private func pressNow(_ why: String) {
        let s = NSSelectorFromString("_playPredominantOrNowPlayingMediaSession:")
        guard let web, let m = class_getInstanceMethod(type(of: web), s) else { return note("now", [why, "なし"]) }
        typealias F = @convention(c) (AnyObject, Selector, @escaping @convention(block) (Bool) -> Void) -> Void
        let cb: @convention(block) (Bool) -> Void = { ok in
            DispatchQueue.main.async { [weak self] in self?.note("now", [why, ok ? 1 : 0]) }
        }
        unsafeBitCast(method_getImplementation(m), to: F.self)(web, s, cb)
    }

    /// 別のやり方: 裏に回った直後に、中断だけを解いてもらう
    private func wake() {
        let s = NSSelectorFromString("_applicationWillEnterForeground")
        guard let v = web?.scrollView.subviews.first(where: { NSStringFromClass(type(of: $0)) == "WKContentView" }), v.responds(to: s) else { return note("wake", ["なし"]) }
        v.perform(s)
        note("wake")
    }

    private func drop(_ f: WKFrameInfo, _ e: Error) {
        note("err", [(e as NSError).code])
        if (e as? WKError)?.code == .javaScriptInvalidFrameTarget { frames.removeAll { $0 === f } }
    }

    // 裏にいるあいだ、様子を見つづける(様子を聞くこと自体が、ウェブの側を起こしておく働きもする)
    private func tick(_ t: Int) {
        guard t == turn, watching, let a = awayAt else { return }
        let dt = Date().timeIntervalSince(a)
        let few = dt < 20 || Int(dt / 5) % 12 == 0 // はじめの20秒は毎回、あとは1分おきに残す
        ask { [weak self] s in
            guard let self, self.turn == t else { return }
            let was = self.playingSince != nil
            self.look(s)
            if few || was == s.paused { self.note("st", s.raw + [self.audible, UIApplication.shared.applicationState.rawValue, self.left]) }
        }
        if Date().timeIntervalSince(lastPlay) > linger {
            note("rest")
            watching = false
            rest()
            return
        }
        after(dt < 20 ? 1 : 5) { [weak self] in self?.tick(t) }
    }

    // MARK: 眠らされないようにする

    private func rest(task only: Bool = false) {
        if task != .invalid {
            UIApplication.shared.endBackgroundTask(task)
            task = .invalid
        }
        if !only, let h = hush {
            h.stop()
            hush = nil
        }
    }

    /// 無音の音を流す。ほかの音とまざる扱いなので、動画の音・ロック画面の表示・ほかのアプリの音には影響しない
    private func hushOn() {
        if hush?.isPlaying == true { return }
        let s = AVAudioSession.sharedInstance()
        do {
            try s.setCategory(.playback, options: [.mixWithOthers])
            try s.setActive(true)
            let p = try AVAudioPlayer(data: Keep.silence)
            p.numberOfLoops = -1
            p.play()
            hush = p
        } catch { note("hush", [(error as NSError).code]) }
    }

    /// 1秒の無音(WAV)
    private static let silence: Data = {
        let rate: UInt32 = 8000, size = rate * 2
        var d = Data()
        func put<T: FixedWidthInteger>(_ v: T) { withUnsafeBytes(of: v.littleEndian) { d.append(contentsOf: $0) } }
        d.append(contentsOf: Array("RIFF".utf8)); put(UInt32(36 + size)); d.append(contentsOf: Array("WAVEfmt ".utf8))
        put(UInt32(16)); put(UInt16(1)); put(UInt16(1)); put(rate); put(rate * 2); put(UInt16(2)); put(UInt16(16))
        d.append(contentsOf: Array("data".utf8)); put(size); d.append(Data(count: Int(size)))
        return d
    }()

    // MARK: 記録

    private var audible: Int { web.flatMap { Priv.bool($0, "_isPlayingAudio") } == true ? 1 : 0 }
    private var left: Int { let t = UIApplication.shared.backgroundTimeRemaining; return t > 9999 ? -1 : Int(t) }

    private func note(_ k: String, _ v: [Any] = []) {
        let ms = awayAt.map { Int(Date().timeIntervalSince($0) * 1000) } ?? -1
        log.append(([ms, k] as [Any]) + v)
        save()
        #if SELFTEST
        BgTest.write(log)
        #endif
    }

    #if SELFTEST
    func testNote(_ v: [Any]) { note("pg", v) }
    #endif

    // アプリごと終わらされても残るように、ときどき端末に書いておく
    private func save(force: Bool = false) {
        guard force || Date().timeIntervalSince(saved) > 4 else { return }
        saved = Date()
        UserDefaults.standard.set(log, forKey: Keep.store)
    }

    private func after(_ s: Double, _ f: @escaping () -> Void) { DispatchQueue.main.asyncAfter(deadline: .now() + s, execute: f) }

    // MARK: 枠の中に置く小さな台本(様子を見る・押す、だけ。ほかの画面からは見えない場所で動く)

    #if SELFTEST
    private static let hosts = "h===''||h==='youtube.com'||h.endsWith('.youtube.com')"
    #else
    private static let hosts = "h==='youtube.com'||h.endsWith('.youtube.com')"
    #endif

    static let script = """
    (() => {
      const h = location.hostname;
      if (window === window.top || !(\(hosts))) return;
      const say = (m) => { try { webkit.messageHandlers.mnFrame.postMessage(m); } catch {} };
      const v = () => { const a = [...document.querySelectorAll('video')]; return a.find((x) => !x.paused) || a.find((x) => x.currentSrc) || a[0]; };
      const st = () => { const x = v(); return x ? [x.paused ? 1 : 0, Math.round(x.currentTime * 10) / 10, x.readyState, document.hidden ? 1 : 0, x.ended ? 1 : 0, x.playbackRate] : []; };
      window.__mn = {
        st,
        play() {
          const x = v();
          if (!x) return 'none';
          if (x.ended) return 'ended';
          if (!x.paused) return 'playing';
          x.play().then(() => say({ k: 'ok', st: st() }), (e) => say({ k: 'no', st: [String(e && e.name || e).slice(0, 40)] }));
          return 'pressed';
        },
      };
      for (const k of ['pause', 'playing', 'ended']) document.addEventListener(k, (e) => { if (e.target instanceof HTMLMediaElement) say({ k, st: st() }); }, true);
      document.addEventListener('visibilitychange', () => say({ k: document.hidden ? 'hidden' : 'shown', st: st() }), true);
      say({ k: 'here' });
    })();
    """

    func attach(to c: WKUserContentController) {
        c.addUserScript(WKUserScript(source: Keep.script, injectionTime: .atDocumentStart, forMainFrameOnly: false, in: Keep.world))
        c.add(self, contentWorld: Keep.world, name: "mnFrame")
    }
}

extension Keep: WKScriptMessageHandler {
    func userContentController(_ c: WKUserContentController, didReceive m: WKScriptMessage) {
        guard !m.frameInfo.isMainFrame, let b = m.body as? [String: Any], let k = b["k"] as? String else { return }
        if k == "playing" { playing = true }
        if k == "pause" || k == "ended" {
            if playing { pausedAt = Date() }
            playing = false
        }
        if k == "here" {
            frames.append(m.frameInfo)
            if frames.count > 3 { frames.removeFirst() }
            return
        }
        guard awayAt != nil else { return }
        note(k, b["st"] as? [Any] ?? [])
        if k == "playing" { watch() } // 長く止めたあとに、ロック画面の ▶ で流し始めたとき
        // 止められた知らせが来たら、見回りを待たずにすぐ押す
        if k == "pause", on, !settled, ways.contains("js") || ways.contains("now") { check("p") }
    }
}

/// WebKit の中の、表に出ていない呼び方を使う部品(自分用のアプリでだけ使う。無くなっていたら何もしない)
enum Priv {
    static func bool(_ o: NSObject, _ name: String) -> Bool? {
        let s = NSSelectorFromString(name)
        guard let m = class_getInstanceMethod(type(of: o), s) else { return nil }
        typealias F = @convention(c) (AnyObject, Selector) -> Bool
        return unsafeBitCast(method_getImplementation(m), to: F.self)(o, s)
    }
}

/// 別のやり方: 「裏に回った」の知らせを、そもそもウェブの側に伝えない(試すためのもの。ふだんは使わない)
@MainActor
enum Stay {
    static var on = false { didSet { if on { _ = ready } } }
    static var skipped = 0

    private static let ready: Bool = {
        let s = NSSelectorFromString("_applicationDidEnterBackground")
        guard let c = NSClassFromString("WKApplicationStateTrackingView"), let m = class_getInstanceMethod(c, s) else { return false }
        typealias F = @convention(c) (AnyObject, Selector) -> Void
        let orig = unsafeBitCast(method_getImplementation(m), to: F.self)
        let block: @convention(block) (AnyObject) -> Void = { me in
            let skip = MainActor.assumeIsolated { () -> Bool in
                if Stay.on { Stay.skipped += 1 }
                return Stay.on
            }
            if !skip { orig(me, s) }
        }
        method_setImplementation(m, imp_implementationWithBlock(block))
        return true
    }()
}
