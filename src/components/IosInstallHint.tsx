import { useEffect, useState } from 'react';
import { Share, Smartphone, X } from 'lucide-react';

const DISMISS_KEY = 'terressamation.ios-clip-dismissed';

/** True on iPhone, iPad, and iPod touch, including iPadOS in desktop mode. */
function isIosDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  if (/iPad|iPhone|iPod/.test(ua)) return true;
  return navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1;
}

/** True when the page already runs as an installed web clip or app window. */
function isStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  const iosStandalone = (navigator as Navigator & { standalone?: boolean }).standalone === true;
  const mediaStandalone =
    typeof window.matchMedia === 'function' && window.matchMedia('(display-mode: standalone)').matches;
  return iosStandalone || mediaStandalone;
}

/**
 * A small tip for iPhone and iPad visitors in Safari. It explains how to save
 * the studio as a Home Screen web clip, and stays hidden after dismissal.
 */
export function IosInstallHint() {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (!isIosDevice() || isStandalone()) return;
    try {
      if (window.localStorage.getItem(DISMISS_KEY) === '1') return;
    } catch {
      // Storage can be blocked in private mode; show the tip anyway.
    }
    setVisible(true);
  }, []);

  if (!visible) return null;

  function dismiss() {
    setVisible(false);
    try {
      window.localStorage.setItem(DISMISS_KEY, '1');
    } catch {
      // Ignore storage errors.
    }
  }

  return (
    <aside className="ios-clip" aria-label="Add Terressamation to your Home Screen">
      <span className="ios-clip-icon" aria-hidden="true">
        <Smartphone size={19} strokeWidth={2.1} />
      </span>
      <div className="ios-clip-copy">
        <p className="ios-clip-kicker">
          <Share size={10} strokeWidth={2.4} aria-hidden="true" />
          iPhone web clip
        </p>
        <p className="ios-clip-title">Keep Terressamation on your Home Screen.</p>
        <p className="ios-clip-text">
          In Safari, tap <strong>Share</strong>, then <strong>Add to Home Screen</strong>. It opens full
          screen like an app, with its own icon.
        </p>
      </div>
      <button
        type="button"
        className="ios-clip-dismiss"
        onClick={dismiss}
        aria-label="Dismiss Home Screen tip"
      >
        <X size={16} strokeWidth={2.3} aria-hidden="true" />
      </button>
    </aside>
  );
}
