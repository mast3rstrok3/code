import { type M, msg } from "gt-react-native";

export function getThreadDeleteConfirmationMessage(m: M, title: string): string {
  return m(
    msg`“${{ title }}” and all sub-threads will be permanently deleted, including their terminal history.`,
  );
}
