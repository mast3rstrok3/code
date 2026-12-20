import { useNavigation, type StaticScreenProps } from "@react-navigation/native";
import type { AssetResource, EnvironmentId } from "@t3tools/contracts";
import { DOM_REPLAY_ROOT_ID, domReplayUrl } from "@t3tools/shared/filePreview";
import { AsyncResult } from "effect/reactivity";
import { useGT } from "gt-react-native";
import { useState } from "react";
import { Platform, Pressable, StatusBar, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { WebView } from "react-native-webview";

import { AppActivityIndicator } from "../../components/ui/AppActivityIndicator";
import { AppText as Text } from "../../components/ui/AppText";
import { IconButton } from "../../components/ui/IconButton";
import { useFreshAssetUrl } from "../../state/assets";

type AppReviewReplayTarget = {
  readonly environmentId: EnvironmentId;
  readonly title: string;
  /** Evidence on the environment's server, or the signed URL a check already carries. */
  readonly source:
    | { readonly kind: "asset"; readonly resource: AssetResource }
    | { readonly kind: "url"; readonly url: string };
};

const REPORT_PLAYER = `window.ReactNativeWebView.postMessage(document.getElementById(${JSON.stringify(DOM_REPLAY_ROOT_ID)}) ? "ready" : "unavailable"); true;`;

/** Plays an rrweb recording full screen in the player page its server hosts. */
export function AppReviewReplayScreen({ route }: StaticScreenProps<AppReviewReplayTarget>) {
  const gt = useGT();
  const navigation = useNavigation();
  const [attempt, setAttempt] = useState(0);
  const { title, environmentId, source } = route.params;
  return (
    <View className="flex-1 bg-black">
      {Platform.OS === "android" ? <StatusBar hidden /> : null}
      <SafeAreaView style={{ flex: 1 }}>
        <View className="flex-row items-center gap-1 pr-4">
          <IconButton
            icon="xmark"
            accessibilityLabel={gt`Close replay`}
            tintColorClassName="accent-white"
            onPress={() => navigation.goBack()}
          />
          <Text numberOfLines={1} className="min-w-0 flex-1 font-t3-medium text-base text-white">
            {title}
          </Text>
        </View>
        <ReplayPlayer
          key={attempt}
          attempt={attempt}
          title={title}
          environmentId={environmentId}
          source={source}
          onRetry={() => setAttempt((current) => current + 1)}
        />
      </SafeAreaView>
    </View>
  );
}

function ReplayPlayer(
  props: AppReviewReplayTarget & { readonly attempt: number; readonly onRetry: () => void },
) {
  const gt = useGT();
  const { source } = props;
  const minted = useFreshAssetUrl(
    props.environmentId,
    source.kind === "asset" ? source.resource : null,
    props.attempt,
  );
  // A renewed signature or a reconnect must not restart the replay, so the first URL stays.
  const [assetUrl, setAssetUrl] = useState(source.kind === "url" ? source.url : null);
  if (assetUrl === null && AsyncResult.isSuccess(minted)) setAssetUrl(minted.value.url);
  const [problem, setProblem] = useState<"outdated" | "failed" | null>(null);

  const url = assetUrl === null ? null : domReplayUrl(assetUrl);
  if (problem === "outdated") {
    return (
      <ReplayNotice
        title={gt`This environment can't play recordings on mobile yet`}
        detail={gt`Its server runs an older version of T3 Code. Update it, or play this recording on web or desktop.`}
      />
    );
  }
  if (
    problem === "failed" ||
    (assetUrl === null ? AsyncResult.isFailure(minted) && !minted.waiting : url === null)
  ) {
    return (
      <ReplayNotice
        title={gt`Could not load this recording`}
        detail={gt`Check the connection to this environment, then try again.`}
        onRetry={props.onRetry}
      />
    );
  }
  if (url === null) {
    return (
      <View className="flex-1">
        <ReplayLoading />
      </View>
    );
  }

  const page = url.split("#", 1)[0];
  return (
    <WebView
      source={{ uri: url }}
      originWhitelist={["*"]}
      accessibilityLabel={props.title}
      allowsInlineMediaPlayback
      mediaPlaybackRequiresUserAction
      allowFileAccess={false}
      mixedContentMode="never"
      textZoom={100}
      bounces={false}
      overScrollMode="never"
      injectedJavaScript={REPORT_PLAYER}
      onMessage={(event) => {
        if (event.nativeEvent.data === "unavailable") setProblem("outdated");
      }}
      // The recorded page's own frames and links stay inert.
      onShouldStartLoadWithRequest={(request) =>
        request.url === "about:srcdoc" ||
        request.url === "about:blank" ||
        request.url.split("#", 1)[0] === page
      }
      onError={() => setProblem("failed")}
      onHttpError={(event) => {
        if (event.nativeEvent.url.split("#", 1)[0] !== page) return;
        setProblem(event.nativeEvent.statusCode === 404 ? "outdated" : "failed");
      }}
      onContentProcessDidTerminate={() => setProblem("failed")}
      onRenderProcessGone={() => setProblem("failed")}
      startInLoadingState
      renderLoading={() => <ReplayLoading />}
      containerStyle={{ backgroundColor: "black" }}
      style={{ flex: 1, backgroundColor: "black" }}
    />
  );
}

function ReplayLoading() {
  const gt = useGT();
  return (
    <View className="absolute inset-0 items-center justify-center bg-black">
      <AppActivityIndicator color="#ffffff" accessibilityLabel={gt`Loading recording`} />
    </View>
  );
}

function ReplayNotice(props: {
  readonly title: string;
  readonly detail: string;
  readonly onRetry?: () => void;
}) {
  const gt = useGT();
  return (
    <View className="flex-1 items-center justify-center gap-2 px-8">
      <Text className="text-center font-t3-bold text-base text-white">{props.title}</Text>
      <Text className="max-w-md text-center text-sm text-white/80">{props.detail}</Text>
      {props.onRetry ? (
        <Pressable
          accessibilityRole="button"
          onPress={props.onRetry}
          className="min-h-11 justify-center px-4 active:opacity-70"
        >
          <Text className="font-t3-medium text-sm text-white">{gt`Try again`}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}
