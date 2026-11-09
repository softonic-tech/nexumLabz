import { guideRoute } from "@/components/guide-view";

const route = guideRoute("readCoa", "es");

export const generateMetadata = route.generateMetadata;
export default route.Page;
