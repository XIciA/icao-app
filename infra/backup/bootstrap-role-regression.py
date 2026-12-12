"""Real PG16+/17 regression for preserving source OID-10 grantor semantics."""
import importlib.util
import json
import os
from pathlib import Path
import shutil
import socket
import subprocess
import tempfile
import unittest

spec = importlib.util.spec_from_file_location('isolation', Path(__file__).with_name('isolated-postgres.py'))
isolation = importlib.util.module_from_spec(spec); spec.loader.exec_module(isolation)


class BootstrapRoleRegression(unittest.TestCase):
    def setUp(self):
        self.root = Path(tempfile.mkdtemp(prefix='icao-roles-', dir='/tmp'))
        self.addCleanup(shutil.rmtree, self.root)
        self.clusters = []
        self.addCleanup(self.stop_all)

    def stop_all(self):
        for cluster in reversed(self.clusters):
            subprocess.run(['pg_ctl', '-D', str(cluster[0]), '-m', 'immediate', '-w', 'stop'],
                           stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, check=True)

    def cluster(self, name, bootstrap):
        data = self.root/name
        with socket.socket() as connection:
            connection.bind(('127.0.0.1', 0)); port = connection.getsockname()[1]
        subprocess.run(['initdb', '-D', str(data), '-A', 'trust', '-U', bootstrap, '--no-locale'],
                       check=True, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)
        subprocess.run(['pg_ctl', '-D', str(data), '-l', str(self.root/(name+'.log')), '-o',
                        f'-F -k {self.root} -h 127.0.0.1 -p {port}', '-w', 'start'],
                       check=True, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)
        cluster = (data, port, bootstrap); self.clusters.append(cluster)
        return cluster

    def sql(self, cluster, sql):
        return subprocess.run(['psql', '-X', '-qAt', '-v', 'ON_ERROR_STOP=1', '-h', '127.0.0.1',
                               '-p', str(cluster[1]), '-U', cluster[2], '-d', 'postgres'],
                              input=sql, capture_output=True)

    def metadata(self, cluster):
        result = self.sql(cluster, b"""
          SELECT json_build_object('roles', (SELECT json_agg(v ORDER BY rolname) FROM (
            SELECT rolname, rolsuper, rolinherit, rolcreaterole, rolcreatedb, rolcanlogin,
              rolreplication, rolbypassrls, rolconnlimit, rolvaliduntil, (SELECT setconfig FROM pg_db_role_setting WHERE setrole=pg_authid.oid AND setdatabase=0) rolconfig, md5(rolpassword) AS password_digest
            FROM pg_authid WHERE rolname NOT LIKE 'pg_%') v),
            'grants', (SELECT json_agg(v ORDER BY role_name,member_name,grantor_name) FROM (
              SELECT r.rolname role_name,m.rolname member_name,g.rolname grantor_name,
                a.admin_option,a.inherit_option,a.set_option
              FROM pg_auth_members a JOIN pg_roles r ON r.oid=a.roleid
              JOIN pg_roles m ON m.oid=a.member JOIN pg_roles g ON g.oid=a.grantor) v));
        """)
        self.assertEqual(result.returncode, 0, result.stderr.decode())
        return json.loads(result.stdout)

    def test_full_dump_keeps_grantors_options_role_settings_and_password_attributes(self):
        source = self.cluster('source', 'supabase_admin')
        fixture = self.sql(source, b"""
          CREATE ROLE postgres NOSUPERUSER CREATEROLE;
          CREATE ROLE anon NOLOGIN;
          CREATE ROLE authenticator NOINHERIT LOGIN;
          ALTER ROLE supabase_admin PASSWORD 'synthetic-regression-only';
          ALTER ROLE postgres SET statement_timeout='7s';
          GRANT anon TO authenticator WITH INHERIT FALSE, SET TRUE GRANTED BY supabase_admin;
          GRANT anon TO postgres WITH ADMIN TRUE, INHERIT TRUE, SET TRUE GRANTED BY supabase_admin;
        """)
        self.assertEqual(fixture.returncode, 0, fixture.stderr.decode())
        dump = subprocess.run(['pg_dumpall', '--roles-only', '-h', '127.0.0.1', '-p', str(source[1]),
                               '-U', 'supabase_admin'], check=True, capture_output=True).stdout
        wrong = self.cluster('wrong', 'random_bootstrap')
        failure = self.sql(wrong, dump)
        self.assertNotEqual(failure.returncode, 0)
        self.assertIn(b'permission denied to grant privileges as role "supabase_admin"', failure.stderr)
        correct = self.cluster('correct', 'supabase_admin')
        replay = isolation.roles_for_bootstrap(dump)
        self.assertEqual(replay.count(b'GRANTED BY'), dump.count(b'GRANTED BY'))
        success = self.sql(correct, replay)
        self.assertEqual(success.returncode, 0, success.stderr.decode())
        self.assertEqual(self.metadata(source), self.metadata(correct))
        bootstrap = self.sql(correct, b"SELECT rolname FROM pg_roles WHERE oid=10")
        self.assertEqual(bootstrap.stdout.strip(), b'supabase_admin')


if __name__ == '__main__': unittest.main()
