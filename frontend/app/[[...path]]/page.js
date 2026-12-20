import Workspace from "../workspace";
export default async function Page({ params }) {
  return <Workspace path={(await params).path || []} />;
}
