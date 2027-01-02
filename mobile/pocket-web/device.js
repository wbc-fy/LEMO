export const CURRENT_USER_ID = "device000000001";
export const mockUsers = [{id:CURRENT_USER_ID, handle:"device", name:"本机玩家", bio:"",
  avatar:{gradient:["#2e65cf","#7aa5f0"],emoji:"🤖"},
  stats:{collections:0,virtual:0,sets:0,posts:0,following:0,followers:0}}];
export const findUserById = id => mockUsers.find(u=>u.id===id);
export const findUserByHandle = handle => mockUsers.find(u=>u.handle===handle);
export const mockOwnedModels=[], mockPublicModels=[], mockVirtualCollectibles=[], mockAchievements=[], mockCollectionSets=[];
export const findSetById = () => undefined;
