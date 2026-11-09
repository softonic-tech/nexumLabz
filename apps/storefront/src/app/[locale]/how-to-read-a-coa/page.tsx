import { guideRoute } from "@/components/guide-view";

const route = guideRoute("readCoa", "en");

export const generateMetadata = route.generateMetadata;
export default route.Page;
