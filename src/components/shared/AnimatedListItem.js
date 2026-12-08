// Bọc một mục trong danh sách để: mục mới trượt nhẹ vào (so le theo index), mục bị xoá mờ đi,
// các mục còn lại tự dồn chỗ mượt mà thay vì nhảy. Bật "Giảm chuyển động" -> hiển thị tĩnh.
//   {items.map((it, i) => <AnimatedListItem key={it.id} index={i}>...</AnimatedListItem>)}
import { memo } from "react";
import Animated, { FadeInDown, FadeOut, LinearTransition } from "react-native-reanimated";

import { useReduceMotion } from "../../hooks/useReduceMotion";

const MAX_STAGGER = 6; // danh sách dài: chỉ vài mục đầu đi so le, phần còn lại hiện cùng lúc
const STAGGER_MS = 45;

const enteringFor = (index) =>
  FadeInDown.duration(300)
    .delay(Math.min(index, MAX_STAGGER) * STAGGER_MS)
    .springify()
    .damping(18)
    .stiffness(180);
const EXITING = FadeOut.duration(160);
const LAYOUT = LinearTransition.springify().damping(20).stiffness(200);

function AnimatedListItem({ index = 0, children, style, ...rest }) {
  const reduce = useReduceMotion();
  return (
    <Animated.View
      {...rest}
      style={style}
      entering={reduce ? undefined : enteringFor(index)}
      exiting={reduce ? undefined : EXITING}
      layout={reduce ? undefined : LAYOUT}
    >
      {children}
    </Animated.View>
  );
}

export default memo(AnimatedListItem);
