import { Pixel } from "./Pixel";
import type { SpriteName } from "./sprites";

const CARDS: { key: string; prop: SpriteName; title: string; body: string }[] = [
  { key: "tz", prop: "clock", title: "You misread a time zone.", body: "Rules pages say “11:59 PM PT”. That is not 11:59 PM where you are. Preflight converts it in code and shows it in your own time." },
  { key: "freeze", prop: "flag", title: "A freeze traps your other entry.", body: "One event bans new production deploys after you submit. Another closes a week later. Preflight spots that clash before you have boxed yourself in." },
  { key: "lie", prop: "shield", title: "The page lies to your AI.", body: "Rules pages are untrusted text, and some carry instructions aimed at AI readers. Preflight only trusts a claim it can find, word for word, on the page." },
];

/** Why this exists: three ways an event gets you. Framed panels, characters spilling over the edges. */
export function Why() {
  return (
    <section className="why" aria-labelledby="why-title">
      <div className="lp-wrap">
        <p className="lp-kicker lp-kicker-dark">Why</p>
        <h2 id="why-title">Three ways an event gets you.</h2>
        <ol className="why-grid">
          {CARDS.map((c) => (
            <li key={c.key} className={`why-card why-${c.key}`}>
              <div className="why-art" aria-hidden="true">
                <Pixel name="pip" className="why-pip" />
                <Pixel name={c.prop} className="why-prop" />
              </div>
              <h3>{c.title}</h3>
              <p>{c.body}</p>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}
