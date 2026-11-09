import { labAnalysisRoute } from "@/components/lab-analysis-view";

const route = labAnalysisRoute("es");

export const generateMetadata = route.generateMetadata;
export default route.Page;
