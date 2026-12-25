import XCTest

/// クラウドの iPhone シミュレーターで、本当にホームへ戻す・画面を切る(ロック)をやって、動画が流れつづけるかを見る。
/// 結果の数字は、アプリの側が Documents/bg-*.json に書く(BgTest.swift)
@MainActor
final class BgUITests: XCTestCase {
    private let list = (ProcessInfo.processInfo.environment["MN_CASES"] ?? "hls-none-home,hls-all-home").split(separator: ",").map(String.init)
    private let board = XCUIApplication(bundleIdentifier: "com.apple.springboard")

    // 1件ずつ別の試験にする(1つがうまくいかなくても、残りが止まらないように)
    func test01() throws { try one(0) }
    func test02() throws { try one(1) }
    func test03() throws { try one(2) }
    func test04() throws { try one(3) }
    func test05() throws { try one(4) }
    func test06() throws { try one(5) }
    func test07() throws { try one(6) }
    func test08() throws { try one(7) }
    func test09() throws { try one(8) }
    func test10() throws { try one(9) }
    func test11() throws { try one(10) }
    func test12() throws { try one(11) }
    func test13() throws { try one(12) }
    func test14() throws { try one(13) }

    private func wait(_ s: TimeInterval) { Thread.sleep(forTimeInterval: s) }

    private func shot(_ name: String) {
        let a = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        a.name = name
        a.lifetime = .keepAlways
        add(a)
    }

    private func lockButton() {
        let s = NSSelectorFromString("pressLockButton")
        if XCUIDevice.shared.responds(to: s) { XCUIDevice.shared.perform(s) } else { print("MNCASE ロックのボタンが無い") }
    }

    /// 画面が消えているか(真っ黒か)
    private var dark: Bool {
        guard let i = XCUIScreen.main.screenshot().image.cgImage else { return true }
        var px = [UInt8](repeating: 0, count: 16 * 16 * 4)
        px.withUnsafeMutableBytes { p in
            let c = CGContext(data: p.baseAddress, width: 16, height: 16, bitsPerComponent: 8, bytesPerRow: 64, space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)
            c?.draw(i, in: CGRect(x: 0, y: 0, width: 16, height: 16))
        }
        return stride(from: 0, to: px.count, by: 4).allSatisfy { px[$0] < 12 && px[$0 + 1] < 12 && px[$0 + 2] < 12 }
    }

    private func light() {
        if dark { lockButton(); wait(1.5) }
        print("MNCASE 画面 \(dark ? "消えている" : "ついている")")
    }

    /// ロック画面の ❚❚ と ▶ を、本当に押してみる
    private func card() {
        wait(6)
        light()
        shot("card")
        print("MNCARD " + board.debugDescription.replacingOccurrences(of: "\n", with: "\nMNCARD ").prefix(9000))
        for (names, s) in [(["Pause", "一時停止"], 14.0), (["Play", "再生"], 6.0)] {
            light()
            let b = board.buttons.matching(NSPredicate(format: "label IN %@", names)).firstMatch
            let ok = b.waitForExistence(timeout: 4)
            print("MNCASE card \(names[0]) \(ok)")
            if ok { b.tap() }
            wait(s)
        }
    }

    private func loop(_ app: XCUIApplication, _ c: String) {
        let lock = c.hasSuffix("lock")
        for i in 1...6 { // 端末が止めに来るのは、開いてから最初に裏へ回したときだけ。毎回開き直す
            app.terminate()
            app.launchEnvironment = ["MN_CASE": "\(c)-\(i)"]
            app.launch()
            guard app.staticTexts["READY"].waitForExistence(timeout: 60) else { print("MNCASE \(c) \(i)回目 ready=false"); continue }
            wait(1)
            if lock { lockButton() } else { XCUIDevice.shared.press(.home) }
            wait(7)
            if lock { light(); board.swipeUp(velocity: .fast); wait(1) }
            app.activate()
            wait(3)
            let back = app.staticTexts["BACK"].waitForExistence(timeout: 30)
            print("MNCASE \(c) \(i)回目 返事=\(back)")
        }
        app.terminate()
    }

    private func one(_ i: Int) throws {
        guard i < list.count else { throw XCTSkip("なし") }
        let c = list[i], way = c.split(separator: "-").map(String.init)[1]
        let app = XCUIApplication()
        app.launchArguments = ["-bgtest"]
        app.launchEnvironment = ["MN_CASE": c]
        app.launch()
        let ready = app.staticTexts["READY"], error = app.staticTexts["ERROR"]
        let end = Date().addingTimeInterval(60)
        while Date() < end, !ready.exists, !error.exists { wait(0.5) }
        let ok = ready.exists
        print("MNCASE \(c) ready=\(ok)")
        guard ok else { shot(c); app.terminate(); return }
        wait(1.5)
        if way == "loop" { return loop(app, c) }
        let longs: [String: TimeInterval] = ["next": 38, "again": 46, "nap": 46]
        let long: TimeInterval = longs[way] ?? 18
        if c.hasSuffix("lock") {
            lockButton()
            if way == "card" { card() } else { wait(long) }
            light()
            shot(c)
            board.swipeUp(velocity: .fast)
            wait(1)
        } else {
            XCUIDevice.shared.press(.home)
            wait(long)
            shot(c)
        }
        app.activate()
        wait(5)
        let back = app.staticTexts["BACK"].waitForExistence(timeout: 25) // 固まったまま戻ったときは、解けるまで待つ
        print("MNCASE \(c) 戻った=\(app.state == .runningForeground) 返事=\(back)")
        app.terminate()
    }
}
