create table users(id serial primary key,name text not null,mobile text unique not null,email text unique not null,
 pass text not null,bio text default '',is_admin boolean default false,blocked boolean default false,
 fails int default 0,locked_until timestamptz);
create table tasks(id serial primary key,user_id int references users on delete cascade,title text not null,
 start_date date not null default (now() at time zone 'Asia/Kolkata')::date);
create table logs(id serial primary key,task_id int references tasks on delete cascade,day int not null,
 note text default '',files text[] default '{}',unique(task_id,day));
alter table users enable row level security;
alter table tasks enable row level security;
alter table logs enable row level security;
