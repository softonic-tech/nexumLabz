import { legitRoute } from "@/components/legit-view";

const route = legitRoute("nl");

export const generateMetadata = route.generateMetadata;
export default route.Page;
