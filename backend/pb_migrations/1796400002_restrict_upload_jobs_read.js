/// <reference path="../pb_data/types.d.ts" />

migrate((app) => {
  const worker = app.findCollectionByNameOrId("processing_workers");
  const jobs = app.findCollectionByNameOrId("upload_jobs");
  jobs.listRule = `@request.auth.collectionId = '${worker.id}'`;
  jobs.viewRule = jobs.listRule;
  app.save(jobs);
}, (app) => {
  const worker = app.findCollectionByNameOrId("processing_workers");
  const jobs = app.findCollectionByNameOrId("upload_jobs");
  jobs.listRule = `(ownerId = @request.auth.id || @request.auth.isAdmin = true) || @request.auth.collectionId = '${worker.id}'`;
  jobs.viewRule = jobs.listRule;
  app.save(jobs);
});
