/**
 * Keyboard and screen-reader shortcut to the main content. It stays hidden
 * until focused with Tab. The click is handled in script so HashRouter routes
 * such as #/documentation are not replaced by a #main-content hash.
 */
export function SkipLink() {
  return (
    <a
      className="skip-link"
      href="#main-content"
      onClick={(event) => {
        event.preventDefault();
        const target = document.getElementById('main-content');
        if (!target) return;
        target.focus({ preventScroll: true });
        target.scrollIntoView({ block: 'start' });
      }}
    >
      Skip to main content
    </a>
  );
}
