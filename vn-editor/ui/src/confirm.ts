import { create } from "zustand";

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
}

interface ConfirmState {
  question: ConfirmQuestion | null;
  answer: (agreed: boolean) => void;
}

export const useConfirm = create<ConfirmState>(() => ({ question: null, answer: () => {} }));

/**
 * Asks in the editor's own window (`ConfirmDialog`) and resolves to true only
 * when the artist presses the action's button.
 *
 * `window.confirm` must not be used: in Tauri it returns a promise, which is
 * always truthy, so the action ran before the artist had answered (#as4h2wbq).
 */
export function askConfirm(question: ConfirmQuestion): Promise<boolean> {
  // A question still open is answered "no" by the next one.
  useConfirm.getState().answer(false);
  return new Promise((resolve) => {
    useConfirm.setState({
      question,
      answer: (agreed) => {
        useConfirm.setState({ question: null, answer: () => {} });
        resolve(agreed);
      },
    });
  });
}
