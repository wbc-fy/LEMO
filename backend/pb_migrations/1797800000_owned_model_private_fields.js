/// <reference path="../pb_data/types.d.ts" />
migrate((app) => {
  const collection = app.findCollectionByNameOrId("owned_models");
  for (const name of ["price", "note", "buildLog"]) collection.fields.getByName(name).hidden = true;
  app.save(collection);
}, (app) => {
  const collection = app.findCollectionByNameOrId("owned_models");
  for (const name of ["price", "note", "buildLog"]) collection.fields.getByName(name).hidden = false;
  app.save(collection);
});
