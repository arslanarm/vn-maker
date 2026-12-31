import { create } from "zustand";
import { t } from "./i18n";

/** One question before something is removed or replaced. */
export interface ConfirmQuestion {
  /** The question itself, one line. */
  title: string;
  /** What will follow from a yes; line breaks are kept. */
  message: string;
  /** The agreeing button: it names the action ("Delete scene"), never "OK". */
  action: string;
  /** Red button for a removal. */
  danger?: boolean;
  /** A second way to go on, next to the agreeing one ("Don't save"). */
  other?: string;
}

/** `true`: the action's button; `"other"`: the second one; `false`: cancelled. */
export type ConfirmAnswer = boolean | "other";

interface ConfirmState {
  question: ConfirmQuestion | null;
  answer: (answer: ConfirmAnswer) => void;
}

export const useConfirm = create<ConfirmState>(() => ({ question: null, answer: () => {} }));

/**
 * Asks in the editor's own window (`ConfirmDialog`) and resolves to true only
 * when the artist presses the action's button.
 *
 * `window.confirm` must not be used: in Tauri it returns a promise, which is
 * always truthy, so the action ran before the artist had answered (#as4h2wbq).
 */
export async function askConfirm(question: Omit<ConfirmQuestion, "other">): Promise<boolean> {
  return (await ask(question)) === true;
}

/** What to do with unsaved edits before their project is left. */
export async function askSave(title: string): Promise<"save" | "discard" | "cancel"> {
  const answer = await ask({
    title: t("leave.title", { title }),
    message: t("leave.message"),
    action: t("common.save"),
    other: t("leave.discard"),
  });
  return answer === true ? "save" : answer === "other" ? "discard" : "cancel";
}

/** The window of questions itself could not be drawn: nobody would see one. */
let broken = false;
export const confirmBroken = () => broken;
export function setConfirmBroken(value: boolean) {
  broken = value;
  if (value) useConfirm.getState().answer(false);
}

function ask(question: ConfirmQuestion): Promise<ConfirmAnswer> {
  if (broken) return Promise.resolve(false);
  // A question still open is answered "no" by the next one.
  useConfirm.getState().answer(false);
  return new Promise((resolve) => {
    useConfirm.setState({
      question,
      answer: (answer) => {
        useConfirm.setState({ question: null, answer: () => {} });
        resolve(answer);
      },
    });
  });
}
