import { memo, useMemo } from "react";
import { Modal, PanResponder, StyleSheet, View } from "react-native";

const EDGE_WIDTH = 24;
const SWIPE_THRESHOLD = 64;
const SWIPE_VELOCITY = 0.55;

function useEdgeSwipePanHandlers(onDismiss, enabled, claimOnStart = false) {
  const responder = useMemo(
    () => {
      const isEdgeSwipe = (_, gesture) =>
        enabled &&
        gesture.x0 <= EDGE_WIDTH &&
        gesture.dx > 6 &&
        Math.abs(gesture.dx) > Math.abs(gesture.dy);

      return PanResponder.create({
        onStartShouldSetPanResponder: () => claimOnStart,
        onMoveShouldSetPanResponder: isEdgeSwipe,
        onMoveShouldSetPanResponderCapture: isEdgeSwipe,
        onPanResponderTerminationRequest: () => false,
        onPanResponderRelease: (_, gesture) => {
          if (
            enabled &&
            gesture.x0 <= EDGE_WIDTH &&
            (gesture.dx >= SWIPE_THRESHOLD || gesture.vx >= SWIPE_VELOCITY) &&
            Math.abs(gesture.dx) > Math.abs(gesture.dy)
          ) {
            onDismiss?.();
          }
        },
      });
    },
    [claimOnStart, enabled, onDismiss],
  );
  return responder.panHandlers;
}

export const EdgeSwipeDismiss = memo(function EdgeSwipeDismiss({ onDismiss, enabled = true }) {
  const panHandlers = useEdgeSwipePanHandlers(onDismiss, enabled, true);

  if (!onDismiss || !enabled) return null;

  return (
    <View
      {...panHandlers}
      collapsable={false}
      pointerEvents="box-only"
      style={styles.edge}
    />
  );
});

const EdgeSwipeModal = memo(function EdgeSwipeModal({
  children,
  onRequestClose,
  dismissOnEdgeSwipe = true,
  ...modalProps
}) {
  const panHandlers = useEdgeSwipePanHandlers(
    onRequestClose,
    dismissOnEdgeSwipe,
  );

  return (
    <Modal {...modalProps} onRequestClose={onRequestClose}>
      <View {...panHandlers} style={styles.modalRoot}>
        {children}
        <EdgeSwipeDismiss onDismiss={onRequestClose} enabled={dismissOnEdgeSwipe} />
      </View>
    </Modal>
  );
});

export default EdgeSwipeModal;

const styles = StyleSheet.create({
  modalRoot: { flex: 1 },
  edge: {
    position: "absolute",
    left: 0,
    top: 0,
    bottom: 0,
    width: EDGE_WIDTH,
    zIndex: 10000,
    elevation: 10000,
  },
});
