import React, {
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import { AlertTriangle, ArrowRightLeft, Trash2 } from "lucide-react";
const ConfirmContext = React.createContext(null);
export const useConfirm = () => useContext(ConfirmContext);

export function ConfirmProvider({ children }) {
  const [request, set] = useState(null);
  const pending = useRef(null);
  const ask = useCallback(
    (title, body, action, { danger = false, typed = false } = {}) => {
      if (pending.current) return Promise.resolve(false);
      return new Promise((resolve) => {
        pending.current = resolve;
        set({ title, body, action, danger, typed });
      });
    },
    [],
  );
  useEffect(
    () => () => {
      pending.current?.(false);
      pending.current = null;
    },
    [],
  );
  function finish(ok) {
    const resolve = pending.current;
    pending.current = null;
    set(null);
    resolve?.(ok);
  }
  return (
    <ConfirmContext.Provider value={ask}>
      {children}
      {request && <Confirmation {...request} finish={finish} />}
    </ConfirmContext.Provider>
  );
}

function Confirmation({ title, body, action, danger, typed, finish }) {
  const dialog = useRef(null);
  const [value, change] = useState("");
  useEffect(() => {
    const el = dialog.current;
    el.showModal();
    el.querySelector(typed ? "input" : "button").focus();
    return () => el.close();
  }, [typed]);
  const Icon = typed ? Trash2 : danger ? AlertTriangle : ArrowRightLeft;
  function end(result) {
    dialog.current.close();
    finish(result);
  }
  return (
    <dialog
      ref={dialog}
      className="decision"
      role="alertdialog"
      aria-labelledby="actionTitle"
      aria-describedby="actionDetail"
      onCancel={(e) => {
        e.preventDefault();
        end(false);
      }}
    >
      <div className="decisionTitle">
        <span>
          <Icon size={21} />
        </span>
        <h2 id="actionTitle">{title}</h2>
      </div>
      <p id="actionDetail">{body}</p>
      {typed && (
        <label>
          Type DELETE to confirm
          <input
            value={value}
            autoComplete="off"
            spellCheck={false}
            onChange={(e) => change(e.target.value)}
          />
        </label>
      )}
      <div className="decisionBtns">
        <button type="button" onClick={() => end(false)}>
          Cancel
        </button>
        <button
          type="button"
          className="primary"
          disabled={typed && value !== "DELETE"}
          onClick={() => end(true)}
        >
          {action}
        </button>
      </div>
    </dialog>
  );
}
export const discard = (ask) =>
  ask(
    "Discard changes?",
    "Your unsaved attendance marks will be lost.",
    "Discard",
    { danger: true },
  );
