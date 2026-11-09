import { labAnalysisRoute } from "@/components/lab-analysis-view";

const route = labAnalysisRoute("nl");

export const generateMetadata = route.generateMetadata;
export default route.Page;
