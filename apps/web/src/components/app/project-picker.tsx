import { useNavigate, useParams } from "@tanstack/react-router";
import type { Project } from "~/server/repo/projects";

const allProjects = "";

export function ProjectPicker({ projects }: { projects: readonly Project[] }) {
  const navigate = useNavigate();
  const { slug } = useParams({ strict: false });

  const choose = async (value: string) => {
    if (value === allProjects) {
      await navigate({ to: "/" });
      return;
    }
    await navigate({ to: "/p/$slug", params: { slug: value } });
  };

  if (projects.length === 0) return null;
  return (
    <label className="workspace-switcher">
      <span className="visually-hidden">Project</span>
      <select value={slug ?? allProjects} onChange={(event) => void choose(event.target.value)}>
        <option value={allProjects}>All projects</option>
        {projects.map((project) => (
          <option key={project.id} value={project.slug}>
            {project.name}
          </option>
        ))}
      </select>
    </label>
  );
}
