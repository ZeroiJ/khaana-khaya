"""
NovaBank CLI - Seed Data Generator
Populates 'novabank_db' with realistic mock users, hashed credentials,
active bank accounts, registered beneficiaries, and sample transaction ledgers.
"""

import os
import sys
import hashlib
import hmac
import secrets
import mysql.connector
from mysql.connector import Error

# Database connection parameters
DB_CONFIG = {
    "host": os.environ.get("DB_HOST", "localhost"),
    "port": int(os.environ.get("DB_PORT", 3306)),
    "user": os.environ.get("DB_USER", "root"),
    "password": os.environ.get("DB_PASSWORD", ""),
    "database": os.environ.get("DB_NAME", "novabank_db"),
}

# Iterations count for PBKDF2
PBKDF2_ITERATIONS = 100_000


def hash_password(password: str) -> str:
    """
    Hashes a plaintext password using PBKDF2-HMAC-SHA256 with a unique random salt.
    Format: <salt>$<hash>
    """
    salt = secrets.token_hex(16)
    key = hashlib.pbkdf2_hmac(
        "sha256",
        password.encode("utf-8"),
        salt.encode("utf-8"),
        PBKDF2_ITERATIONS,
    ).hex()
    return f"{salt}${key}"


def seed_database():
    """
    Inserts sample users, accounts, beneficiaries, and transactions into novabank_db.
    Maintains clean cursor scope, transaction safety, and granular error handling.
    """
    conn = None
    cursor = None

    print("\n=======================================================")
    print("         NovaBank CLI - Seed Data Generation")
    print("=======================================================")
    print(f"[*] Target DB: {DB_CONFIG['database']} @ {DB_CONFIG['host']}:{DB_CONFIG['port']}")
    print("-------------------------------------------------------")

    # Define Mock Dataset
    raw_users = [
        ("alice_wong", "Alice@2024!", "Alice Wong"),
        ("bob_miller", "Bob@2024!", "Bob Miller"),
        ("charlie_davis", "Charlie@2024!", "Charlie Davis"),
        ("diana_prince", "Diana@2024!", "Diana Prince"),
    ]

    accounts_map = {
        "alice_wong": ("ACC10001001", 12500.00, 5000.00),
        "bob_miller": ("ACC10002002", 7450.50, 5000.00),
        "charlie_davis": ("ACC10003003", 980.00, 2500.00),
        "diana_prince": ("ACC10004004", 32000.00, 10000.00),
    }

    beneficiary_relationships = [
        ("alice_wong", "ACC10002002", "Bob Miller"),
        ("alice_wong", "ACC10004004", "Diana Prince"),
        ("bob_miller", "ACC10001001", "Alice Wong"),
        ("charlie_davis", "ACC10001001", "Alice Wong"),
    ]

    sample_transactions = [
        ("ACC10001001", "ACC10002002", 450.00, "TRANSFER", "SUCCESS"),
        ("ACC10002002", "ACC10003003", 120.00, "TRANSFER", "SUCCESS"),
        ("ACC10004004", "ACC10001001", 1500.00, "TRANSFER", "SUCCESS"),
        ("ACC10001001", "ACC10004004", 300.00, "TRANSFER", "SUCCESS"),
    ]

    try:
        conn = mysql.connector.connect(**DB_CONFIG)
        cursor = conn.cursor(dictionary=True)

        print("[*] Connected to database. Preparing tables...")

        # Disable foreign key checks temporarily to allow clean reset of existing demo data
        cursor.execute("SET FOREIGN_KEY_CHECKS = 0;")
        cursor.execute("TRUNCATE TABLE transactions;")
        cursor.execute("TRUNCATE TABLE beneficiaries;")
        cursor.execute("TRUNCATE TABLE accounts;")
        cursor.execute("TRUNCATE TABLE users;")
        cursor.execute("SET FOREIGN_KEY_CHECKS = 1;")

        # 1. Insert Users
        print("[*] Inserting mock users with PBKDF2 hashed passwords...")
        user_ids = {}
        insert_user_sql = """
            INSERT INTO users (username, password_hash, full_name)
            VALUES (%s, %s, %s);
        """
        for username, plain_pw, full_name in raw_users:
            hashed_pw = hash_password(plain_pw)
            cursor.execute(insert_user_sql, (username, hashed_pw, full_name))
            user_ids[username] = cursor.lastrowid
            print(f"    -> User created: '{username}' (Name: {full_name}, ID: {user_ids[username]})")

        # 2. Insert Accounts
        print("\n[*] Inserting accounts with initial balances...")
        insert_account_sql = """
            INSERT INTO accounts (user_id, account_number, balance, daily_limit, status)
            VALUES (%s, %s, %s, %s, 'ACTIVE');
        """
        for username, (acc_no, balance, limit) in accounts_map.items():
            u_id = user_ids[username]
            cursor.execute(insert_account_sql, (u_id, acc_no, balance, limit))
            print(f"    -> Account linked: {acc_no} (User: {username}, Balance: ${balance:,.2f}, Daily Limit: ${limit:,.2f})")

        # 3. Insert Beneficiaries
        print("\n[*] Registering pre-approved beneficiaries...")
        insert_beneficiary_sql = """
            INSERT INTO beneficiaries (user_id, beneficiary_account_number, beneficiary_name)
            VALUES (%s, %s, %s);
        """
        for username, dest_acc, b_name in beneficiary_relationships:
            u_id = user_ids[username]
            cursor.execute(insert_beneficiary_sql, (u_id, dest_acc, b_name))
            print(f"    -> Beneficiary added for '{username}': {b_name} ({dest_acc})")

        # 4. Insert Sample Ledger Transactions
        print("\n[*] Generating initial ledger transactions...")
        insert_tx_sql = """
            INSERT INTO transactions (sender_account, receiver_account, amount, transaction_type, status)
            VALUES (%s, %s, %s, %s, %s);
        """
        for sender, receiver, amt, tx_type, status in sample_transactions:
            cursor.execute(insert_tx_sql, (sender, receiver, amt, tx_type, status))
            print(f"    -> Transaction logged: {sender} -> {receiver} | ${amt:,.2f} [{status}]")

        # Commit all changes atomically
        conn.commit()
        print("\n[SUCCESS] Seed data injected successfully!")
        print("\nDefault Demo Credentials:")
        print("  Username: alice_wong    | Password: Alice@2024!   | Account: ACC10001001")
        print("  Username: bob_miller    | Password: Bob@2024!     | Account: ACC10002002")
        print("  Username: charlie_davis | Password: Charlie@2024! | Account: ACC10003003")
        print("  Username: diana_prince  | Password: Diana@2024!   | Account: ACC10004004")
        return True

    except Error as e:
        print(f"\n[ERROR] MySQL Seed Error ({e.errno}): {e.msg}", file=sys.stderr)
        if conn:
            conn.rollback()
            print("[*] Transaction rolled back due to error.")
        return False

    except Exception as e:
        print(f"\n[ERROR] Unexpected error during seeding: {e}", file=sys.stderr)
        if conn:
            conn.rollback()
        return False

    finally:
        if cursor is not None:
            cursor.close()
        if conn is not None and conn.is_connected():
            conn.close()
            print("[*] Database connection closed safely.")


if __name__ == "__main__":
    success = seed_database()
    sys.exit(0 if success else 1)
