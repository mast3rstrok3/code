import { useGT } from "gt-react-native";

import { ListRow } from "../../components/ui/ListRow";
import { ListSection } from "../../components/ui/ListSection";
import { Notice } from "../../components/ui/Notice";
import type { AppStackActions } from "./useAppStackActions";

/** What the last action reported: its error, and a start's notice with the URL it answered with. */
export function AppStackNotices(props: { readonly actions: AppStackActions }) {
  const gt = useGT();
  const { actions } = props;
  const url = actions.notice?.url ?? null;
  return (
    <>
      {actions.error ? (
        <Notice
          tone="danger"
          icon="exclamationmark.triangle"
          message={actions.error}
          onDismiss={actions.dismissError}
        />
      ) : null}
      {actions.notice ? (
        <Notice
          icon="info.circle"
          message={actions.notice.message}
          onDismiss={actions.dismissNotice}
        />
      ) : null}
      {url ? (
        <ListSection>
          <ListRow
            icon="globe"
            label={gt`Open the running app`}
            description={url}
            onPress={() => void actions.openUrl(url)}
          />
        </ListSection>
      ) : null}
    </>
  );
}
