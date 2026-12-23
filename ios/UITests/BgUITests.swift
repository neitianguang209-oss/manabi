import XCTest

/// クラウドの iPhone シミュレーターで、本当にホームへ戻す・画面を切る(ロック)をやって、動画が流れつづけるかを見る。
/// 結果の数字は、アプリの側が Documents/bg-*.json に書く(BgTest.swift)
@MainActor
final class BgUITests: XCTestCase {
    func testAll() {
        continueAfterFailure = true
        let list = ProcessInfo.processInfo.environment["MN_CASES"] ?? "hls-none-home,hls-js-home"
        for c in list.split(separator: ",").map(String.init) { one(c) }
    }

    private func lockButton() {
        let s = NSSelectorFromString("pressLockButton")
        if XCUIDevice.shared.responds(to: s) { XCUIDevice.shared.perform(s) } else { print("MNCASE ロックのボタンが無い") }
    }

    private func one(_ c: String) {
        let app = XCUIApplication()
        app.launchArguments = ["-bgtest"]
        app.launchEnvironment = ["MN_CASE": c]
        app.launch()
        let ready = app.staticTexts["READY"], error = app.staticTexts["ERROR"]
        let end = Date().addingTimeInterval(45)
        while Date() < end, !ready.exists, !error.exists { Thread.sleep(forTimeInterval: 0.5) }
        let ok = ready.exists
        print("MNCASE \(c) ready=\(ok)")
        if ok {
            Thread.sleep(forTimeInterval: 1.5)
            let shot = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
            shot.name = c
            shot.lifetime = .keepAlways
            add(shot)
            if c.hasSuffix("lock") {
                lockButton()
                Thread.sleep(forTimeInterval: 24)
                lockButton()
                Thread.sleep(forTimeInterval: 1)
                XCUIApplication(bundleIdentifier: "com.apple.springboard").swipeUp(velocity: .fast)
            } else {
                XCUIDevice.shared.press(.home)
                Thread.sleep(forTimeInterval: 24)
            }
            app.activate()
            Thread.sleep(forTimeInterval: 4)
        }
        app.terminate()
    }
}
