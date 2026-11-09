import { guideRoute } from "@/components/guide-view";

const route = guideRoute("verifySupplier", "es");

export const generateMetadata = route.generateMetadata;
export default route.Page;
