import UIKit
import WebKit

/// 画面の作り方の共通部分
enum Web {
    static let home = URL(string: "https://neitianguang209-oss.github.io/manabi/")!
    static let host = "neitianguang209-oss.github.io"
    static let path = "/manabi/" // 同じ住所に、ほかの自作アプリもある。このアプリの身内は、まなびの画面だけ

    static func isHome(_ url: URL?) -> Bool { url?.host == host && (url?.path ?? "").appending("/").hasPrefix(path) }

    /// YouTube と Google に、いつもの Safari と同じ画面を出してもらうための名乗り(中身は同じ WebKit)
    static var agent: String {
        let v = ProcessInfo.processInfo.operatingSystemVersion
        let ver = "Version/\(v.majorVersion).\(v.minorVersion)"
        return UIDevice.current.userInterfaceIdiom == .pad ? "\(ver) Safari/605.1.15" : "\(ver) Mobile/15E148 Safari/604.1"
    }

    /// まなびにはめ込んだ YouTube に自分のログイン(Premium)が届くように、サイトをまたぐ受け渡しを止める仕組みを、このアプリの中だけ切る。
    /// Safari の設定「サイト越えトラッキングを防ぐ」をオフにするのと同じ働きで、Safari やほかのアプリには影響しない。
    /// (このアプリで開くのは、まなび・YouTube・Google のログインだけ。App Store には出せない呼び方なので、自分用のアプリでだけ使う。
    ///  ひきがたりの専用アプリで、iPhone・iPad とも届くことを確かめてある)
    /// これが効かない iOS になったら、設定アプリ → アプリ → まなび の「サイト越えトラッキングを許可」が控えになる(project.yml)
    static let passage: Bool = {
        let s = NSSelectorFromString("_setResourceLoadStatisticsEnabled:")
        guard let m = class_getInstanceMethod(WKWebsiteDataStore.self, s) else { return false }
        typealias F = @convention(c) (AnyObject, Selector, Bool) -> Void
        unsafeBitCast(method_getImplementation(m), to: F.self)(WKWebsiteDataStore.default(), s, false)
        return true
    }()

    static func config(bound: Bool) -> WKWebViewConfiguration {
        let c = WKWebViewConfiguration()
        c.websiteDataStore = .default() // 記録・設定・ログインは、この端末のこのアプリの中に残る
        _ = passage
        c.applicationNameForUserAgent = agent
        c.allowsInlineMediaPlayback = true
        c.allowsPictureInPictureMediaPlayback = true
        c.allowsAirPlayForMediaPlayback = true
        c.mediaTypesRequiringUserActionForPlayback = [] // 「見る」を押したら、動画の ▶ を押し直さなくても流れるように
        c.limitsNavigationsToAppBoundDomains = bound
        return c
    }

    static func isYouTube(_ host: String?) -> Bool {
        guard let h = host?.lowercased() else { return false }
        return h == "youtube.com" || h.hasSuffix(".youtube.com") || h == "youtu.be"
    }

    /// YouTube にログインしているか。印の有無だけを見て、中身は読まない・どこにも送らない
    static func loggedIn(_ done: @escaping (Bool) -> Void) {
        WKWebsiteDataStore.default().httpCookieStore.getAllCookies { all in
            done(all.contains { $0.name == "LOGIN_INFO" && $0.domain.hasSuffix("youtube.com") })
        }
    }

    static var build: String { Bundle.main.infoDictionary?["CFBundleVersion"] as? String ?? "" }
}
