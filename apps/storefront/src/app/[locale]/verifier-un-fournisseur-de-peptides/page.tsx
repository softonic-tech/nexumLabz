import { guideRoute } from "@/components/guide-view";

const route = guideRoute("verifySupplier", "fr");

export const generateMetadata = route.generateMetadata;
export default route.Page;
