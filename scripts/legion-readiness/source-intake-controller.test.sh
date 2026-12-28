#!/usr/bin/env bash
# Exercise the actual controller reservation in an isolated throwaway cluster.
set -euo pipefail
umask 077
dir=$(cd "$(dirname "$0")" && pwd -P)
image=sha256:3645570cccdfa447589da9f57dd740faa29b30938e861289a5574b6ca6b03826
[[ $(docker image inspect "$image" --format '{{.Id}}') == "$image" ]]
tmp=$(mktemp -d)
id=""
finishFixture() {
  if [[ $id =~ ^[a-f0-9]{64}$ ]]; then
    docker stop -t 4 "$id" >/dev/null
  fi
  rm -f "$tmp/intake.ts"
  rmdir "$tmp"
}
trap finishFixture EXIT
id=$(docker run --rm -d --pull never --network none --read-only --cap-drop ALL --security-opt no-new-privileges=true --user 999:999 \
  --cpus 1 --memory 450m --pids-limit 70 --label org.heymegabyte.job=legion-source-qualification \
  --tmpfs /tmp:rw,nodev,nosuid,noexec,mode=1777,size=64m \
  --tmpfs /var/lib/postgresql/data:rw,nodev,nosuid,noexec,mode=0700,uid=999,gid=999,size=160m \
  --env PGHOST=/tmp --entrypoint /bin/bash "$image" -euc '
  initdb --auth-local=peer --auth-host=reject --username=postgres --data-checksums >/tmp/init.log
  exec postgres -D "$PGDATA" -c listen_addresses= -c unix_socket_directories=/tmp -c shared_buffers=16MB -c jit=off')
[[ $id =~ ^[a-f0-9]{64}$ ]]
for ((n = 0; n < 70; n++)); do
  if docker exec "$id" pg_isready -q -U postgres; then break; fi
done
docker exec "$id" createdb -U postgres paperclip
# Only the container ID changes. Never accept a live target or a user-supplied DB.
[[ $(grep -Fc '"paperclip-legion-db"' "$dir/source-intake.ts") == 1 ]]
sed "s/\"paperclip-legion-db\"/\"$id\"/" "$dir/source-intake.ts" >"$tmp/intake.ts"
if grep -Fq 'paperclip-legion-db' "$tmp/intake.ts"; then exit 1; fi
cd "$tmp"
node --input-type=module - "$id" <<'NODE'
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {withControllerReservation} from './intake.ts';
const id=process.argv[2];
assert.match(id,/^[a-f0-9]{64}$/);
const company="11111111-1111-4111-8111-111111111111";
const ticket={project:'22222222-2222-4222-8222-222222222222',workspace:'33333333-3333-4333-8333-333333333333',name:'example.app'};
const sql=(input)=>execFileSync('/usr/bin/docker',['exec','-i',id,'psql','-XqtA','-U','postgres','-d','paperclip','-v','ON_ERROR_STOP=1'],{input,timeout:4000,encoding:'utf8',stdio:['pipe','pipe','pipe']}).trim();
sql(`
CREATE TABLE companies(id uuid primary key,status text,paused_at timestamptz);
CREATE TABLE projects(id uuid primary key,company_id uuid references companies,status text,paused_at timestamptz,archived_at timestamptz);
CREATE TABLE project_workspaces(id uuid primary key,project_id uuid references projects,company_id uuid,is_primary boolean,source_type text,cwd text,repo_ref text,default_ref text,repo_url text);
CREATE TABLE execution_workspaces(id int primary key,company_id uuid,project_id uuid references projects);
CREATE TABLE issues(id int primary key,company_id uuid,project_id uuid references projects,execution_run_id int,checkout_run_id int);
CREATE TABLE heartbeat_runs(id int primary key,company_id uuid,issue_id int references issues,status text,started_at timestamptz,created_at timestamptz);
CREATE TABLE execution_workspace_runtime_leases(id int primary key,company_id uuid,execution_workspace_id int references execution_workspaces,expires_at timestamptz);
CREATE TABLE workspace_operations(id int primary key,company_id uuid,execution_workspace_id int references execution_workspaces,status text,issue_id int references issues,heartbeat_run_id int references heartbeat_runs);
INSERT INTO companies VALUES ('${company}','active',NULL);
INSERT INTO projects VALUES ('${ticket.project}','${company}','in_progress',NULL,NULL);
INSERT INTO project_workspaces VALUES ('${ticket.workspace}','${ticket.project}','${company}',TRUE,'git_repo','/repo','main','main','https://github.com/heymegabyte/example.app');
INSERT INTO execution_workspaces VALUES (1,'${company}','${ticket.project}');
INSERT INTO issues VALUES (2,'${company}','${ticket.project}',NULL,NULL);
INSERT INTO heartbeat_runs VALUES(3,'${company}',2,'succeeded',NULL,now());
INSERT INTO execution_workspace_runtime_leases VALUES(4,'${company}',1,now()-interval '1 hour');
INSERT INTO workspace_operations VALUES(5,'${company}',1,'succeeded',NULL,NULL),(6,'${company}',NULL,'succeeded',2,NULL),(7,'${company}',NULL,'succeeded',NULL,3);
`);
sql(`ALTER TABLE issues ADD COLUMN project_workspace_id uuid REFERENCES project_workspaces;
ALTER TABLE issues ADD COLUMN claim_lease_expires_at timestamptz;
ALTER TABLE issues ADD COLUMN execution_workspace_id int REFERENCES execution_workspaces;
ALTER TABLE issues ADD FOREIGN KEY(execution_run_id) REFERENCES heartbeat_runs;
ALTER TABLE issues ADD FOREIGN KEY(checkout_run_id) REFERENCES heartbeat_runs;
ALTER TABLE execution_workspaces ADD COLUMN project_workspace_id uuid REFERENCES project_workspaces;
ALTER TABLE execution_workspaces ADD COLUMN source_issue_id int REFERENCES issues;
ALTER TABLE execution_workspaces ADD COLUMN derived_from_execution_workspace_id int REFERENCES execution_workspaces;
ALTER TABLE execution_workspace_runtime_leases ADD COLUMN owner_issue_id int REFERENCES issues;
ALTER TABLE execution_workspace_runtime_leases ADD COLUMN owner_run_id int REFERENCES heartbeat_runs;`);
const run=(write)=>withControllerReservation(ticket,company,'/repo',()=>{},write);
const writers=[
 "UPDATE execution_workspace_runtime_leases SET expires_at=now()+interval '1 hour'",
 ...[5,6,7].map(n=>"UPDATE workspace_operations SET status='running' WHERE id="+n),
 "UPDATE heartbeat_runs SET status='running'",
 "INSERT INTO workspace_operations VALUES(8,'11111111-1111-4111-8111-111111111111',1,'running',NULL,NULL)",
 "INSERT INTO execution_workspace_runtime_leases VALUES(9,'11111111-1111-4111-8111-111111111111',1,now()+interval '2 hours')",
 "UPDATE projects SET paused_at=now()",
 "UPDATE companies SET paused_at=now()",
 "INSERT INTO heartbeat_runs VALUES(10,'11111111-1111-4111-8111-111111111111',2,'running',now(),now())",
 "UPDATE issues SET company_id=NULL WHERE id=2",
 "UPDATE execution_workspaces SET company_id=NULL WHERE id=1",
];
for (const action of writers) {
  const attempt=()=>sql("BEGIN; SET LOCAL lock_timeout='60ms';"+action+";ROLLBACK;");
  attempt();
  let fenced=false;
  await run(()=>{
    assert.throws(attempt,e=>/lock timeout/.test(String(e.stderr)),"competing mutation was not fenced");
    fenced=true;
  });
  assert.ok(fenced);
  attempt();
}
for (const [action,undo] of [
 [writers[0],"UPDATE execution_workspace_runtime_leases SET expires_at=now()-interval '1 hour'"],
 ...writers.slice(1,4).map(x=>[x,"UPDATE workspace_operations SET status='succeeded'"]),
 [writers[4],"UPDATE heartbeat_runs SET status='succeeded'"],
 [writers[7],"UPDATE projects SET paused_at=NULL"],
 [writers[8],"UPDATE companies SET paused_at=NULL"],
]){
  sql(action);
  let changed=false;
  await assert.rejects(run(()=>{changed=true}),/project not eligible/);
  assert.ok(!changed);
  sql(undo);
}
const other='44444444-4444-4444-8444-444444444444';
for(const [table,key,child] of [
 ['issues',2,writers[9]], ['execution_workspaces',1,writers[6]],
 ['workspace_operations',5,writers[6]], ['heartbeat_runs',3,writers[9]],
 ['execution_workspace_runtime_leases',4,writers[6]],
]){
 sql(`UPDATE ${table} SET company_id='${other}' WHERE id=${key}`);
 let admitted=false;
 await assert.rejects(run(()=>{
   admitted=true;
   sql("BEGIN;SET LOCAL lock_timeout='40ms';"+child+";ROLLBACK;");
 }),/project not eligible/);
 assert.ok(!admitted);
 sql(`UPDATE ${table} SET company_id='${company}' WHERE id=${key}`);
}
for(const col of ['execution_run_id','checkout_run_id']){
 sql("UPDATE heartbeat_runs SET issue_id=NULL; UPDATE issues SET "+col+"=3; UPDATE heartbeat_runs SET status='running'");
 const refused=async()=>{
   let entered=false;
   await assert.rejects(run(()=>{entered=true}),/project not eligible/);
   assert.ok(!entered);
 };
 await refused();
 sql("UPDATE heartbeat_runs SET status='queued',created_at=now()-interval '1 day'");
 await refused();
 sql("UPDATE heartbeat_runs SET status='succeeded',company_id=NULL");
 await refused();
 sql("UPDATE heartbeat_runs SET company_id='"+company+"';UPDATE workspace_operations SET status='running' WHERE id=7");
 await refused();
 sql("UPDATE workspace_operations SET status='succeeded';UPDATE execution_workspace_runtime_leases SET execution_workspace_id=NULL,owner_run_id=3,expires_at=now()+interval '30 minutes'");
 await refused();
 sql("UPDATE execution_workspace_runtime_leases SET expires_at=now()-interval '30 minutes'");
 for(const action of [writers[4],writers[3],writers[0]]){
   const attempt=()=>sql("BEGIN;SET LOCAL lock_timeout='50ms';"+action+";ROLLBACK;");
   attempt();
   let fenced=false;
   await run(()=>{
     assert.throws(attempt,e=>/lock timeout/.test(String(e.stderr)),"reverse link was not fenced");
     fenced=true;
   });
   assert.ok(fenced);
   attempt();
 }
 sql("UPDATE issues SET "+col+"=NULL; UPDATE heartbeat_runs SET issue_id=2;UPDATE execution_workspace_runtime_leases SET owner_run_id=NULL,execution_workspace_id=1");
}
// An issue whose only project link is execution_workspace_id must block admission.
sql("UPDATE issues SET execution_workspace_id=1,project_id=NULL;UPDATE heartbeat_runs SET status='running'");
const denied=async()=>{
 let entered=false;
 await assert.rejects(run(()=>{entered=true}),/project not eligible/);
 assert.ok(!entered);
};
await denied();
sql("UPDATE heartbeat_runs SET status='succeeded'");
await denied();
sql("UPDATE issues SET project_id='"+ticket.project+"'");
const lateLinks=[
 "UPDATE issues SET project_id=NULL WHERE id=2",
 "INSERT INTO issues(id,company_id,execution_workspace_id) VALUES(90,'"+company+"',1)",
 "INSERT INTO execution_workspaces(id,company_id,derived_from_execution_workspace_id) VALUES(91,'"+company+"',1)",
 "INSERT INTO execution_workspaces(id,company_id,source_issue_id) VALUES(92,'"+company+"',2)",
];
for(const action of lateLinks){
 const attempt=()=>sql("BEGIN; SET LOCAL lock_timeout='50ms';"+action+";ROLLBACK;");
 attempt();
 let fenced=false;
 await run(()=>{assert.throws(attempt,e=>/lock timeout/.test(String(e.stderr)));fenced=true;});
 assert.ok(fenced);
 attempt();
}
for(const [i,action] of lateLinks.entries()){
 if(i===0) continue;
 sql(action);await denied();
 sql(i===1?"DELETE FROM issues WHERE id=90":"DELETE FROM execution_workspaces WHERE id IN(91,92)");
}
// Ownership must close across every endpoint even when the record is idle.
const otherProject='55555555-5555-4555-8555-555555555555';
const foreignWorkspace='66666666-6666-4666-8666-666666666666';
const sibling='77777777-7777-4777-8777-777777777777';
sql(`
 INSERT INTO projects VALUES ('${otherProject}','${company}','in_progress',NULL,NULL);
 INSERT INTO project_workspaces(id,project_id,company_id) VALUES
   ('${foreignWorkspace}','${otherProject}','${company}'),('${sibling}','${ticket.project}','${company}');
 INSERT INTO execution_workspaces(id,company_id,project_id) VALUES(81,'${company}','${otherProject}');
 INSERT INTO issues(id,company_id,project_id) VALUES(82,'${company}','${otherProject}');
 INSERT INTO heartbeat_runs VALUES(83,'${company}',82,'succeeded',NULL,now());
 UPDATE execution_workspaces SET project_workspace_id='${sibling}' WHERE id=1;
 UPDATE issues SET project_workspace_id='${ticket.workspace}' WHERE id=2;
 UPDATE execution_workspace_runtime_leases SET owner_issue_id=2,owner_run_id=3 WHERE id=4;
 UPDATE workspace_operations SET issue_id=2,heartbeat_run_id=3 WHERE id=5;
`);
const crossed=[
 ["issues",2,"execution_run_id",83,null],
 ["issues",2,"checkout_run_id",83,null],
 ["issues",82,"checkout_run_id",3,null],
 ["issues",82,"execution_run_id",3,null],
 ["issues",2,"project_workspace_id",foreignWorkspace,ticket.workspace],
 ["issues",82,"project_workspace_id",sibling,null],
 ["execution_workspaces",1,"project_workspace_id",foreignWorkspace,sibling],
 ["execution_workspaces",81,"project_workspace_id",sibling,null],
 ["project_workspaces",sibling,"company_id",other,company],
 ["project_workspaces",sibling,"project_id",otherProject,ticket.project],
 ["execution_workspace_runtime_leases",4,"execution_workspace_id",81,1],
 ["execution_workspace_runtime_leases",4,"owner_issue_id",82,2],
 ["execution_workspace_runtime_leases",4,"owner_run_id",83,3],
 ["workspace_operations",5,"execution_workspace_id",81,1],
 ["workspace_operations",5,"issue_id",82,2],
 ["workspace_operations",5,"heartbeat_run_id",83,3],
 ["issues",2,"claim_lease_expires_at","2099-12-01",null],
];
for(const [table,key,field,bad,good] of crossed){
 const update=(value)=>"UPDATE "+table+" SET "+field+"="+(value===null?"NULL":"'"+value+"'")+" WHERE id='"+key+"'";
 const action=update(bad);
 sql(action);
 await denied();
 sql(update(good));
 const attempt=()=>sql("BEGIN; SET LOCAL lock_timeout='50ms';"+action+";ROLLBACK;");
 attempt();
 let fenced=false;
 await run(()=>{assert.throws(attempt,e=>/lock timeout/.test(String(e.stderr)),action);fenced=true;});
 assert.ok(fenced);
 attempt();
}
console.log('Two-session checks passed for 39 competing writes, 7 holds, 5 owner mismatches, 15 reverse-link cases and 17 endpoint checks.');
NODE
