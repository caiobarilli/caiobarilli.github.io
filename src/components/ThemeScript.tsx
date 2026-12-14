export const THEME_KEY = "cb-theme";

/** Temporarily disabled: keeps Light Mode exclusively active while preserving dark-mode code for future reactivation. */
export const DARK_MODE_ENABLED = false;

/** Sets data-theme before first paint: forced light while DARK_MODE_ENABLED is false, else saved choice or light. */
const script = DARK_MODE_ENABLED
  ? `(function(){try{var t=localStorage.getItem("${THEME_KEY}");}catch(e){}if(t!=="light"&&t!=="dark"){t="light";}document.documentElement.dataset.theme=t;})();`
  : `(function(){document.documentElement.dataset.theme="light";})();`;

export function ThemeScript() {
  return <script dangerouslySetInnerHTML={{ __html: script }} />;
}
