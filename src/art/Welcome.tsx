import { Pixel } from "./Pixel";

/** Empty-workspace state: Pip points at the three things to do, in the order the page lays them out. */
export function Welcome() {
  return (
    <div className="panel welcome">
      <Pixel name="pip" className="welcome-pip" />
      <div>
        <h2>Nothing tracked yet</h2>
        <ol className="welcome-steps">
          <li><b>Add an event.</b> Use the <em>Add an event</em> panel (on the left, or above on a phone). Paste a rules URL or the text.</li>
          <li><b>Read the evidence.</b> Every rule appears here with its quote and a status chip.</li>
          <li><b>Tick off requirements</b> as you confirm them, and watch the countdown.</li>
        </ol>
      </div>
    </div>
  );
}

/** A small plane that crosses its box while Preflight works. Static under reduced motion. */
export function Flight() {
  return (
    <div className="flight" aria-hidden="true">
      <Pixel name="plane" className="flight-plane" />
    </div>
  );
}
