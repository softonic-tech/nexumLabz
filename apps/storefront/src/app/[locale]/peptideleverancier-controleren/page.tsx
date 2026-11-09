import { guideRoute } from "@/components/guide-view";

const route = guideRoute("verifySupplier", "nl");

export const generateMetadata = route.generateMetadata;
export default route.Page;
