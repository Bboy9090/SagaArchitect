-- Synthetic test data only.
insert into users (id, name, email, password_hash, created_at, updated_at) values
 ('00000000-0000-4000-8000-0000000000c1','Owner Synthetic','owner@example.invalid','x',now(),now()),
 ('00000000-0000-4000-8000-0000000000c2','Other Synthetic','other@example.invalid','x',now(),now());
insert into projects (id, owner_id, name) values
 ('11111111-1111-4111-8111-111111111111','00000000-0000-4000-8000-0000000000c1','Cloud Canon Saga'),
 ('22222222-2222-4222-8222-222222222222','00000000-0000-4000-8000-0000000000c2','Someone Else Saga');
insert into factions (id, project_id, name, type, ideology, canon_status) values
 ('33333333-3333-4333-8333-333333333333','11111111-1111-4111-8111-111111111111','Iron Market','guild','Profit above all','canon');
insert into characters (id, project_id, faction_id, name, title, role, motivations, fears, powers, weaknesses, canon_status) values
 ('44444444-4444-4444-8444-444444444444','11111111-1111-4111-8111-111111111111','33333333-3333-4333-8333-333333333333','Kai Jax','The Ash Runner','Courier who outruns the storm','Find his sister','Fire','Speed','Pride','canon'),
 ('55555555-5555-4555-8555-555555555555','11111111-1111-4111-8111-111111111111',null,'Nameless Scout',null,null,null,null,null,null,'draft');
insert into locations (project_id, name, type, region, description, canon_status) values
 ('11111111-1111-4111-8111-111111111111','Ashblock Heights','district','North Rim','Smoke-choked rooftops','canon');
insert into timeline_events (project_id, title, era_marker, summary, canon_status) values
 ('11111111-1111-4111-8111-111111111111','The Long Burn','Year 0','The storm first reached the city','canon');
insert into story_arcs (project_id, title, type, summary, canon_status) values
 ('11111111-1111-4111-8111-111111111111','Sister Search','main','Kai hunts for his sister','canon');
insert into lore_rules (project_id, category, title, description, canon_status) values
 ('11111111-1111-4111-8111-111111111111','physics','Ash never settles','Ash stays airborne for a full day','canon');
insert into characters (project_id, name, canon_status) values ('22222222-2222-4222-8222-222222222222','Private Character','canon');
insert into scenes (id, project_id, title, summary, "order", canon_status) values
 ('66666666-6666-4666-8666-666666666666','11111111-1111-4111-8111-111111111111','Rooftop Chase','Kai flees across the rooftops',1,'canon');
insert into storyboard_panels (scene_id, panel_number, visual_prompt, action_description, camera_shot) values
 ('66666666-6666-4666-8666-666666666666',1,'Wide shot of smoky rooftops','Kai leaps a gap','wide');
