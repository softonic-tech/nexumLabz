import { guideRoute } from "@/components/guide-view";

const route = guideRoute("readCoa", "fr");

export const generateMetadata = route.generateMetadata;
export default route.Page;
