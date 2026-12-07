import { requireOptionalNativeModule } from "expo";

// Chỉ có trên iOS. null ở Android / Expo Go.
export default requireOptionalNativeModule("CoupleCallKit");
