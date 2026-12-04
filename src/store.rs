//! The tasks store: projects (a name and their members), tasks in a
//! project (title, notes, who does it, when it is due, which column it is
//! in, its place there), each task's checklist, the project's labels on
//! its tasks, comments on a task and who finished it.

use ortus_core::storage::{AsyncStore, AsyncTx, Migration, Row, StoreResult, Value};

use std::collections::HashMap;

use serde_json::{json, Value as Json};

pub const MIGRATIONS: &[Migration] = &[
    Migration {
        version: 1,
        name: "projects, tasks, checklists",
        sql: "CREATE TABLE tasks_projects (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        owner_id TEXT NOT NULL,
        created_at BIGINT NOT NULL
    );
    CREATE TABLE tasks_members (
        project_id TEXT NOT NULL,
        user_id TEXT NOT NULL,
        PRIMARY KEY (project_id, user_id)
    );
    CREATE INDEX tasks_members_user ON tasks_members (user_id);
    CREATE TABLE tasks_items (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL,
        title TEXT NOT NULL,
        notes TEXT NOT NULL,
        assignee_id TEXT,
        due_at BIGINT,
        state TEXT NOT NULL,
        position BIGINT NOT NULL,
        created_by TEXT NOT NULL,
        created_at BIGINT NOT NULL,
        updated_at BIGINT NOT NULL,
        done_at BIGINT,
        source TEXT
    );
    CREATE INDEX tasks_items_project ON tasks_items (project_id, state, position);
    CREATE INDEX tasks_items_assignee ON tasks_items (assignee_id, state);
    CREATE TABLE tasks_checks (
        task_id TEXT NOT NULL,
        n BIGINT NOT NULL,
        text TEXT NOT NULL,
        done BIGINT NOT NULL,
        PRIMARY KEY (task_id, n)
    )",
    },
    Migration {
        version: 2,
        name: "labels, comments, who finished a task",
        sql: "CREATE TABLE tasks_labels (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL,
        name TEXT NOT NULL,
        colour TEXT NOT NULL,
        created_at BIGINT NOT NULL
    );
    CREATE INDEX tasks_labels_project ON tasks_labels (project_id);
    CREATE TABLE tasks_item_labels (
        task_id TEXT NOT NULL,
        label_id TEXT NOT NULL,
        PRIMARY KEY (task_id, label_id)
    );
    CREATE INDEX tasks_item_labels_label ON tasks_item_labels (label_id);
    CREATE TABLE tasks_comments (
        id TEXT PRIMARY KEY,
        task_id TEXT NOT NULL,
        author_id TEXT NOT NULL,
        text TEXT NOT NULL,
        created_at BIGINT NOT NULL
    );
    CREATE INDEX tasks_comments_task ON tasks_comments (task_id, created_at);
    ALTER TABLE tasks_items ADD COLUMN done_by TEXT",
    },
];

/// The columns of a project's board, in order.
pub const STATES: [&str; 4] = ["todo", "doing", "waiting", "done"];

/// Tasks in one project at most; checklist items in one task at most.
pub const MAX_TASKS: i64 = 5000;
pub const MAX_CHECKS: i64 = 100;
pub const MAX_MEMBERS: i64 = 500;
/// Labels in one project, on one task; comments on one task.
pub const MAX_LABELS: usize = 50;
pub const MAX_TASK_LABELS: usize = 10;
pub const MAX_COMMENTS: i64 = 500;

/// The colours a label can have (the client draws each with a class).
pub const PALETTE: [&str; 6] = ["teal", "orange", "blue", "lime", "red", "violet"];

pub fn now() -> i64 {
    ortus_core::program::now_ms()
}

pub fn new_id(prefix: &str) -> String {
    format!("{prefix}{}", ortus_core::auth::random_hex(12))
}

pub struct Project {
    pub id: String,
    pub name: String,
    pub owner: String,
}

fn project_of(r: &Row) -> Project {
    Project {
        id: r.text(0).map(str::to_string).unwrap_or_default(),
        name: r.text(1).map(str::to_string).unwrap_or_default(),
        owner: r.text(2).map(str::to_string).unwrap_or_default(),
    }
}

/// The projects someone is a member of, by name.
pub async fn projects_of(s: &dyn AsyncStore, user: &str) -> StoreResult<Vec<Project>> {
    Ok(s.query(
        "SELECT p.id, p.name, p.owner_id FROM tasks_projects p
         JOIN tasks_members m ON m.project_id = p.id
         WHERE m.user_id = $1 ORDER BY p.name, p.id",
        &[user.into()],
    )
    .await?
    .iter()
    .map(project_of)
    .collect())
}

/// A project, if the person is one of its members.
pub async fn project(s: &dyn AsyncStore, user: &str, id: &str) -> StoreResult<Option<Project>> {
    Ok(s.query(
        "SELECT p.id, p.name, p.owner_id FROM tasks_projects p
         JOIN tasks_members m ON m.project_id = p.id
         WHERE p.id = $1 AND m.user_id = $2",
        &[id.into(), user.into()],
    )
    .await?
    .first()
    .map(project_of))
}

pub async fn members(s: &dyn AsyncStore, project: &str) -> StoreResult<Vec<String>> {
    Ok(s.query(
        "SELECT user_id FROM tasks_members WHERE project_id = $1 ORDER BY user_id",
        &[project.into()],
    )
    .await?
    .iter()
    .filter_map(|r| r.text(0).map(str::to_string))
    .collect())
}

pub async fn is_member(s: &dyn AsyncStore, project: &str, user: &str) -> StoreResult<bool> {
    Ok(!s
        .query(
            "SELECT 1 FROM tasks_members WHERE project_id = $1 AND user_id = $2",
            &[project.into(), user.into()],
        )
        .await?
        .is_empty())
}

pub async fn add_member(tx: &mut dyn AsyncTx, project: &str, user: &str) -> StoreResult<()> {
    let there = !tx
        .query(
            "SELECT 1 FROM tasks_members WHERE project_id = $1 AND user_id = $2",
            &[project.into(), user.into()],
        )
        .await?
        .is_empty();
    if !there {
        tx.execute(
            "INSERT INTO tasks_members (project_id, user_id) VALUES ($1, $2)",
            &[project.into(), user.into()],
        )
        .await?;
    }
    Ok(())
}

pub async fn create_project(
    s: &dyn AsyncStore,
    owner: &str,
    name: &str,
    others: &[String],
) -> StoreResult<String> {
    let id = new_id("p");
    let mut tx = s.begin().await?;
    tx.execute(
        "INSERT INTO tasks_projects (id, name, owner_id, created_at) VALUES ($1, $2, $3, $4)",
        &[id.as_str().into(), name.into(), owner.into(), now().into()],
    )
    .await?;
    add_member(tx.as_mut(), &id, owner).await?;
    for o in others {
        add_member(tx.as_mut(), &id, o).await?;
    }
    tx.commit().await?;
    Ok(id)
}

pub const TASK_COLUMNS: &str = "id, project_id, title, notes, assignee_id, due_at, state, position, created_by, created_at, updated_at, done_at, source, done_by";

pub struct Task {
    pub id: String,
    pub project: String,
    pub title: String,
    pub notes: String,
    pub assignee: Option<String>,
    pub due_at: Option<i64>,
    pub state: String,
    pub position: i64,
    pub created_by: String,
    pub created_at: i64,
    pub updated_at: i64,
    pub done_at: Option<i64>,
    pub source: Option<String>,
    /// Who moved it to done (while it is done).
    pub done_by: Option<String>,
}

pub fn task_of(r: &Row) -> Task {
    Task {
        id: r.text(0).map(str::to_string).unwrap_or_default(),
        project: r.text(1).map(str::to_string).unwrap_or_default(),
        title: r.text(2).map(str::to_string).unwrap_or_default(),
        notes: r.text(3).map(str::to_string).unwrap_or_default(),
        assignee: r.text(4).map(str::to_string),
        due_at: r.int(5),
        state: r.text(6).map(str::to_string).unwrap_or_default(),
        position: r.int(7).unwrap_or(0),
        created_by: r.text(8).map(str::to_string).unwrap_or_default(),
        created_at: r.int(9).unwrap_or(0),
        updated_at: r.int(10).unwrap_or(0),
        done_at: r.int(11),
        source: r.text(12).map(str::to_string),
        done_by: r.text(13).map(str::to_string),
    }
}

pub async fn task(s: &dyn AsyncStore, id: &str) -> StoreResult<Option<Task>> {
    Ok(s.query(
        &format!("SELECT {TASK_COLUMNS} FROM tasks_items WHERE id = $1"),
        &[id.into()],
    )
    .await?
    .first()
    .map(task_of))
}

pub async fn tasks_in(s: &dyn AsyncStore, project: &str) -> StoreResult<Vec<Task>> {
    Ok(s.query(
        &format!("SELECT {TASK_COLUMNS} FROM tasks_items WHERE project_id = $1 ORDER BY position, created_at"),
        &[project.into()],
    )
    .await?
    .iter()
    .map(task_of)
    .collect())
}

/// Tasks someone does: open ones first by due time, then the done ones
/// of the last two weeks.
pub async fn assigned_to(s: &dyn AsyncStore, user: &str) -> StoreResult<Vec<Task>> {
    Ok(s.query(
        &format!(
            "SELECT {TASK_COLUMNS} FROM tasks_items WHERE assignee_id = $1
             AND (state <> 'done' OR done_at > $2)
             ORDER BY CASE WHEN state = 'done' THEN 1 ELSE 0 END, COALESCE(due_at, 9223372036854775807), created_at"
        ),
        &[user.into(), (now() - 14 * 86_400_000).into()],
    )
    .await?
    .iter()
    .map(task_of)
    .collect())
}

/// The place after the last card of a column.
pub async fn next_position(tx: &mut dyn AsyncTx, project: &str, state: &str) -> StoreResult<i64> {
    Ok(tx
        .query(
            "SELECT CAST(COALESCE(MAX(position), 0) AS BIGINT) FROM tasks_items WHERE project_id = $1 AND state = $2",
            &[project.into(), state.into()],
        )
        .await?
        .first()
        .and_then(|r| r.int(0))
        .unwrap_or(0)
        + 1024)
}

/// The place a card takes when it comes into a column without a place:
/// the end, but the top of Done (the newest finished first, so the
/// column's first few cards are the latest). Within a column, a card
/// without a place goes to the end (next_position).
pub async fn arrival_position(
    tx: &mut dyn AsyncTx,
    project: &str,
    state: &str,
) -> StoreResult<i64> {
    if state != "done" {
        return next_position(tx, project, state).await;
    }
    Ok(tx
        .query(
            "SELECT CAST(COALESCE(MIN(position), 0) AS BIGINT) FROM tasks_items WHERE project_id = $1 AND state = $2",
            &[project.into(), state.into()],
        )
        .await?
        .first()
        .and_then(|r| r.int(0))
        .unwrap_or(0)
        - 1024)
}

pub async fn count_in(s: &dyn AsyncStore, project: &str) -> StoreResult<i64> {
    Ok(s.query(
        "SELECT COUNT(*) FROM tasks_items WHERE project_id = $1",
        &[project.into()],
    )
    .await?
    .first()
    .and_then(|r| r.int(0))
    .unwrap_or(0))
}

pub struct Check {
    pub n: i64,
    pub text: String,
    pub done: bool,
}

pub async fn checks(s: &dyn AsyncStore, task: &str) -> StoreResult<Vec<Check>> {
    Ok(s.query(
        "SELECT n, text, done FROM tasks_checks WHERE task_id = $1 ORDER BY n",
        &[task.into()],
    )
    .await?
    .iter()
    .map(|r| Check {
        n: r.int(0).unwrap_or(0),
        text: r.text(1).map(str::to_string).unwrap_or_default(),
        done: r.int(2).unwrap_or(0) != 0,
    })
    .collect())
}

/// (done, all) of each task of a project.
pub async fn check_counts(
    s: &dyn AsyncStore,
    project: &str,
) -> StoreResult<HashMap<String, (i64, i64)>> {
    Ok(s.query(
        "SELECT c.task_id, CAST(SUM(c.done) AS BIGINT), COUNT(*) FROM tasks_checks c
         JOIN tasks_items t ON t.id = c.task_id WHERE t.project_id = $1 GROUP BY c.task_id",
        &[project.into()],
    )
    .await?
    .iter()
    .map(|r| {
        (
            r.text(0).map(str::to_string).unwrap_or_default(),
            (r.int(1).unwrap_or(0), r.int(2).unwrap_or(0)),
        )
    })
    .collect())
}

pub struct Label {
    pub id: String,
    pub name: String,
    pub colour: String,
}

impl Label {
    pub fn json(&self) -> Json {
        json!({"id": self.id, "name": self.name, "colour": self.colour})
    }
}

/// A project's labels, by name.
pub async fn labels(s: &dyn AsyncStore, project: &str) -> StoreResult<Vec<Label>> {
    Ok(s.query(
        "SELECT id, name, colour FROM tasks_labels WHERE project_id = $1 ORDER BY name, id",
        &[project.into()],
    )
    .await?
    .iter()
    .map(|r| Label {
        id: r.text(0).map(str::to_string).unwrap_or_default(),
        name: r.text(1).map(str::to_string).unwrap_or_default(),
        colour: r.text(2).map(str::to_string).unwrap_or_default(),
    })
    .collect())
}

/// The label ids on each task of a project (or of one task).
pub async fn task_labels(
    s: &dyn AsyncStore,
    project: &str,
    task: Option<&str>,
) -> StoreResult<HashMap<String, Vec<String>>> {
    let rows = match task {
        Some(t) => {
            s.query(
                "SELECT task_id, label_id FROM tasks_item_labels WHERE task_id = $1",
                &[t.into()],
            )
            .await?
        }
        None => {
            s.query(
                "SELECT i.task_id, i.label_id FROM tasks_item_labels i
                 JOIN tasks_items t ON t.id = i.task_id WHERE t.project_id = $1",
                &[project.into()],
            )
            .await?
        }
    };
    let mut out: HashMap<String, Vec<String>> = HashMap::new();
    for r in rows {
        if let (Some(t), Some(l)) = (r.text(0), r.text(1)) {
            out.entry(t.to_string()).or_default().push(l.to_string());
        }
    }
    Ok(out)
}

/// A label asked for on a task: by name, with a colour when it is new.
pub struct LabelIn {
    pub name: String,
    pub colour: Option<String>,
}

/// Puts these labels (by name, case aside) on a task, in place of the
/// ones it had; a name the project has no label for yet becomes one, in
/// the colour asked for or the next of the palette. The caller checked
/// the names and the counts.
pub async fn set_labels(
    tx: &mut dyn AsyncTx,
    project: &str,
    task: &str,
    wanted: &[LabelIn],
) -> StoreResult<()> {
    let mut have: Vec<(String, String, String)> = tx
        .query(
            "SELECT id, name, colour FROM tasks_labels WHERE project_id = $1",
            &[project.into()],
        )
        .await?
        .iter()
        .map(|r| {
            (
                r.text(0).map(str::to_string).unwrap_or_default(),
                r.text(1).map(str::to_string).unwrap_or_default(),
                r.text(2).map(str::to_string).unwrap_or_default(),
            )
        })
        .collect();
    tx.execute(
        "DELETE FROM tasks_item_labels WHERE task_id = $1",
        &[task.into()],
    )
    .await?;
    let mut put: Vec<String> = Vec::new();
    for w in wanted {
        let found = have
            .iter()
            .find(|(_, n, _)| n.to_lowercase() == w.name.to_lowercase())
            .map(|(id, _, _)| id.clone());
        let id = match found {
            Some(id) => id,
            None => {
                let id = new_id("l");
                let colour = w
                    .colour
                    .clone()
                    .filter(|c| PALETTE.contains(&c.as_str()))
                    .unwrap_or_else(|| {
                        // The first colour no label has yet; then round again.
                        PALETTE
                            .iter()
                            .find(|p| !have.iter().any(|(_, _, c)| c == *p))
                            .unwrap_or(&PALETTE[have.len() % PALETTE.len()])
                            .to_string()
                    });
                tx.execute(
                    "INSERT INTO tasks_labels (id, project_id, name, colour, created_at) VALUES ($1, $2, $3, $4, $5)",
                    &[
                        id.as_str().into(),
                        project.into(),
                        w.name.as_str().into(),
                        colour.as_str().into(),
                        now().into(),
                    ],
                )
                .await?;
                have.push((id.clone(), w.name.clone(), colour));
                id
            }
        };
        if !put.contains(&id) {
            tx.execute(
                "INSERT INTO tasks_item_labels (task_id, label_id) VALUES ($1, $2)",
                &[task.into(), id.as_str().into()],
            )
            .await?;
            put.push(id);
        }
    }
    Ok(())
}

/// How many labels a project has, and which of these names it lacks.
pub async fn label_room(
    s: &dyn AsyncStore,
    project: &str,
    names: &[&str],
) -> StoreResult<(usize, usize)> {
    let have: Vec<String> = s
        .query(
            "SELECT name FROM tasks_labels WHERE project_id = $1",
            &[project.into()],
        )
        .await?
        .iter()
        .filter_map(|r| r.text(0).map(str::to_lowercase))
        .collect();
    let mut new: Vec<String> = Vec::new();
    for n in names {
        let n = n.to_lowercase();
        if !have.contains(&n) && !new.contains(&n) {
            new.push(n);
        }
    }
    Ok((have.len(), new.len()))
}

pub struct Comment {
    pub id: String,
    pub author: String,
    pub text: String,
    pub created_at: i64,
}

pub async fn comments(s: &dyn AsyncStore, task: &str) -> StoreResult<Vec<Comment>> {
    Ok(s.query(
        "SELECT id, author_id, text, created_at FROM tasks_comments WHERE task_id = $1 ORDER BY created_at, id",
        &[task.into()],
    )
    .await?
    .iter()
    .map(|r| Comment {
        id: r.text(0).map(str::to_string).unwrap_or_default(),
        author: r.text(1).map(str::to_string).unwrap_or_default(),
        text: r.text(2).map(str::to_string).unwrap_or_default(),
        created_at: r.int(3).unwrap_or(0),
    })
    .collect())
}

/// How many comments a task has and who wrote the last one.
#[derive(Clone, Default)]
pub struct CommentStats {
    pub count: i64,
    pub last_by: Option<String>,
    pub last_at: i64,
}

/// The comment counts and last commenters of a project's tasks (or of one task).
pub async fn comment_stats(
    s: &dyn AsyncStore,
    project: &str,
    task: Option<&str>,
) -> StoreResult<HashMap<String, CommentStats>> {
    let rows = match task {
        Some(t) => {
            s.query(
                "SELECT task_id, author_id, created_at FROM tasks_comments WHERE task_id = $1 ORDER BY created_at, id",
                &[t.into()],
            )
            .await?
        }
        None => {
            s.query(
                "SELECT c.task_id, c.author_id, c.created_at FROM tasks_comments c
                 JOIN tasks_items t ON t.id = c.task_id WHERE t.project_id = $1
                 ORDER BY c.created_at, c.id",
                &[project.into()],
            )
            .await?
        }
    };
    let mut out: HashMap<String, CommentStats> = HashMap::new();
    for r in rows {
        let Some(t) = r.text(0) else { continue };
        let e = out.entry(t.to_string()).or_default();
        e.count += 1;
        e.last_by = r.text(1).filter(|a| !a.is_empty()).map(str::to_string);
        e.last_at = r.int(2).unwrap_or(0);
    }
    Ok(out)
}

pub fn task_json(t: &Task, checks: Option<&[Check]>, counts: Option<(i64, i64)>) -> Json {
    let mut v = json!({
        "id": t.id,
        "project": t.project,
        "title": t.title,
        "notes": t.notes,
        "assignee": t.assignee,
        "dueAt": t.due_at,
        "state": t.state,
        "position": t.position,
        "createdBy": t.created_by,
        "createdAt": t.created_at,
        "updatedAt": t.updated_at,
        "doneAt": t.done_at,
        "source": t.source,
        "doneBy": t.done_by,
    });
    if let Some(c) = checks {
        v["checks"] = c
            .iter()
            .map(|c| json!({"n": c.n, "text": c.text, "done": c.done}))
            .collect();
        v["checked"] = json!([c.iter().filter(|c| c.done).count(), c.len()]);
    } else if let Some((done, all)) = counts {
        v["checked"] = json!([done, all]);
    }
    v
}

/// A person leaves: their memberships go, tasks they did are nobody's,
/// projects with no one left go with their tasks; projects they owned
/// pass to another member.
pub async fn forget(tx: &mut dyn AsyncTx, user: &str) -> StoreResult<()> {
    let owned: Vec<String> = tx
        .query(
            "SELECT id FROM tasks_projects WHERE owner_id = $1",
            &[user.into()],
        )
        .await?
        .iter()
        .filter_map(|r| r.text(0).map(str::to_string))
        .collect();
    tx.execute(
        "DELETE FROM tasks_members WHERE user_id = $1",
        &[user.into()],
    )
    .await?;
    tx.execute(
        "UPDATE tasks_items SET assignee_id = NULL WHERE assignee_id = $1",
        &[user.into()],
    )
    .await?;
    tx.execute(
        "UPDATE tasks_items SET created_by = '' WHERE created_by = $1",
        &[user.into()],
    )
    .await?;
    tx.execute(
        "UPDATE tasks_items SET done_by = NULL WHERE done_by = $1",
        &[user.into()],
    )
    .await?;
    // Their comments go (as in documents).
    tx.execute(
        "DELETE FROM tasks_comments WHERE author_id = $1",
        &[user.into()],
    )
    .await?;
    for p in owned {
        let next = tx
            .query(
                "SELECT user_id FROM tasks_members WHERE project_id = $1 ORDER BY user_id",
                &[p.as_str().into()],
            )
            .await?
            .first()
            .and_then(|r| r.text(0).map(str::to_string));
        match next {
            Some(n) => {
                tx.execute(
                    "UPDATE tasks_projects SET owner_id = $1 WHERE id = $2",
                    &[n.as_str().into(), p.as_str().into()],
                )
                .await?;
                // The project's tasks stay found: their search entries pass
                // to the new owner before the core forgets the old one's.
                let ids: Vec<String> = tx
                    .query(
                        "SELECT id FROM tasks_items WHERE project_id = $1",
                        &[p.as_str().into()],
                    )
                    .await?
                    .iter()
                    .filter_map(|r| r.text(0).map(str::to_string))
                    .collect();
                ortus_core::search::set_owner_in(&mut *tx, "tasks", user, &n, &ids).await?;
            }
            None => {
                let ids: Vec<String> = tx
                    .query(
                        "SELECT id FROM tasks_items WHERE project_id = $1",
                        &[p.as_str().into()],
                    )
                    .await?
                    .iter()
                    .filter_map(|r| r.text(0).map(str::to_string))
                    .collect();
                // Their search entries are the person's: the core forgets them.
                for id in ids {
                    delete_task_parts(&mut *tx, &id).await?;
                }
                tx.execute(
                    "DELETE FROM tasks_labels WHERE project_id = $1",
                    &[p.as_str().into()],
                )
                .await?;
                tx.execute(
                    "DELETE FROM tasks_items WHERE project_id = $1",
                    &[p.as_str().into()],
                )
                .await?;
                tx.execute(
                    "DELETE FROM tasks_projects WHERE id = $1",
                    &[p.as_str().into()],
                )
                .await?;
            }
        }
    }
    Ok(())
}

/// A task's checklist, labels and comments (before the task itself goes).
pub async fn delete_task_parts(tx: &mut dyn AsyncTx, task: &str) -> StoreResult<()> {
    for table in ["tasks_checks", "tasks_item_labels", "tasks_comments"] {
        tx.execute(
            &format!("DELETE FROM {table} WHERE task_id = $1"),
            &[task.into()],
        )
        .await?;
    }
    Ok(())
}

pub fn value_opt_text(v: Option<&str>) -> Value {
    match v {
        Some(t) => t.into(),
        None => Value::Null,
    }
}

pub fn value_opt_int(v: Option<i64>) -> Value {
    match v {
        Some(t) => t.into(),
        None => Value::Null,
    }
}
