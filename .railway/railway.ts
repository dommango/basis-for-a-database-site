import { defineRailway, github, project, service } from "railway/iac";

// This repository owns the website's service and nothing else in the project.
// Without this line, applying the file would delete the archive job and the database.
export const partial = "site";

export default defineRailway(() => {
  const site = service("basis-for-a-database", {
    // checkSuites is "Wait for CI": leaving it out turns it off.
    source: github("dommango/basis-for-a-database-site", { branch: "main", checkSuites: true }),
    build: { builder: "DOCKERFILE", dockerfilePath: "Dockerfile" },
    start: "node server/index.js",
    healthcheck: "/healthz",
    healthcheckTimeout: 60,
    deploy: { restartPolicyType: "ON_FAILURE", restartPolicyMaxRetries: 5 },
  });

  return project("basis-for-a-database", {
    id: "2e03f8a0-f5a5-4502-b2bf-bbdd1c22d63a",
    variables: { managed: false },
    resources: [site],
  });
});
