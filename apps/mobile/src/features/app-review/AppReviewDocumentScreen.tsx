import type { StaticScreenProps } from "@react-navigation/native";
import type { EnvironmentId, ThreadId } from "@t3tools/contracts";
import { useGT } from "gt-react-native";
import { Platform, ScrollView } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { AppText as Text } from "../../components/ui/AppText";
import { useThreadAppReviews } from "../../state/appReview";
import { AppStackSheetFrame } from "../app-stacks/AppStackSheetFrame";
import { AppReviewRecordDocument } from "./AppReviewDocument";

type AppReviewDocumentTarget = {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
  readonly reviewId: string;
};

export function AppReviewDocumentScreen({ route }: StaticScreenProps<AppReviewDocumentTarget>) {
  const gt = useGT();
  const insets = useSafeAreaInsets();
  const target = route.params;
  const reviews = useThreadAppReviews(target.environmentId, target.threadId);
  const record = reviews.data?.find((candidate) => candidate.id === target.reviewId);

  return (
    <AppStackSheetFrame
      screenId="thread-app-review-document-native"
      title={record?.document.brief || gt`App Review`}
    >
      {record ? (
        <AppReviewRecordDocument
          record={record}
          environmentId={target.environmentId}
          paddingBottom={Math.max(insets.bottom, 16) + 16}
        />
      ) : (
        <ScrollView
          className="flex-1"
          contentInsetAdjustmentBehavior={Platform.OS === "ios" ? "automatic" : "never"}
          contentContainerClassName="px-5 pt-8"
        >
          <Text className="text-center text-sm text-foreground-muted">
            {reviews.error ??
              (reviews.data === undefined
                ? gt`Loading the review…`
                : gt`This review is no longer available.`)}
          </Text>
        </ScrollView>
      )}
    </AppStackSheetFrame>
  );
}
