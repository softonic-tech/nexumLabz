import { labAnalysisRoute } from "@/components/lab-analysis-view";

const route = labAnalysisRoute("en");

export const generateMetadata = route.generateMetadata;
export default route.Page;
