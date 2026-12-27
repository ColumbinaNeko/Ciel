/** 本地项目持久化已统一到 app/projectRepository.ts；这里保留同名 re-export 兼容调用方。 */
export { LOCAL_PROJECTS_KEY, loadLocalProjects, saveLocalProjects, commitLocalProjects } from "../../app/projectRepository";
