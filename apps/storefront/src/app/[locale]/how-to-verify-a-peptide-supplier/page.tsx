import { guideRoute } from "@/components/guide-view";

const route = guideRoute("verifySupplier", "en");

export const generateMetadata = route.generateMetadata;
export default route.Page;
