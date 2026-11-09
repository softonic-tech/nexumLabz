import { legitRoute } from "@/components/legit-view";

const route = legitRoute("en");

export const generateMetadata = route.generateMetadata;
export default route.Page;
