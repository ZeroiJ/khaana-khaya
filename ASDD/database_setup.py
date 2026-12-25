"""
NovaBank CLI - Database Setup Script
Creates the 'novabank_db' database and initializes normalized schema tables
with primary keys, foreign keys, unique constraints, and check/enum types.
"""

import os
import sys
import mysql.connector
from mysql.connector import Error

# Configurable database connection parameters (environment variables or fallback defaults)
DB_CONFIG = {
    "host": os.environ.get("DB_HOST", "localhost"),
    "port": int(os.environ.get("DB_PORT", 3306)),
    "user": os.environ.get("DB_USER", "root"),
    "password": os.environ.get("DB_PASSWORD", ""),
}

DB_NAME = os.environ.get("DB_NAME", "novabank_db")

TABLES = {}

# 1. users: Stores identity and authentication details
TABLES["users"] = """
CREATE TABLE IF NOT EXISTS users (
    id INT AUTO_INCREMENT PRIMARY KEY,
    username VARCHAR(50) NOT NULL UNIQUE,
    password_hash VARCHAR(255) NOT NULL,
    full_name VARCHAR(100) NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
"""

# 2. accounts: Stores bank accounts tied to users
TABLES["accounts"] = """
CREATE TABLE IF NOT EXISTS accounts (
    id INT AUTO_INCREMENT PRIMARY KEY,
    user_id INT NOT NULL,
    account_number VARCHAR(20) NOT NULL UNIQUE,
    balance DECIMAL(15, 2) NOT NULL DEFAULT 0.00,
    daily_limit DECIMAL(15, 2) NOT NULL DEFAULT 5000.00,
    status ENUM('ACTIVE', 'SUSPENDED', 'CLOSED') NOT NULL DEFAULT 'ACTIVE',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_accounts_user FOREIGN KEY (user_id)
        REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
"""

# 3. beneficiaries: Stores whitelisted recipient accounts registered by a user
TABLES["beneficiaries"] = """
CREATE TABLE IF NOT EXISTS beneficiaries (
    id INT AUTO_INCREMENT PRIMARY KEY,
    user_id INT NOT NULL,
    beneficiary_account_number VARCHAR(20) NOT NULL,
    beneficiary_name VARCHAR(100) NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_beneficiaries_user FOREIGN KEY (user_id)
        REFERENCES users (id) ON DELETE CASCADE,
    CONSTRAINT fk_beneficiaries_account FOREIGN KEY (beneficiary_account_number)
        REFERENCES accounts (account_number) ON DELETE CASCADE,
    CONSTRAINT uq_user_beneficiary UNIQUE (user_id, beneficiary_account_number)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
"""

# 4. transactions: Historical ledger recording all money movements
TABLES["transactions"] = """
CREATE TABLE IF NOT EXISTS transactions (
    id INT AUTO_INCREMENT PRIMARY KEY,
    sender_account VARCHAR(20) NOT NULL,
    receiver_account VARCHAR(20) NOT NULL,
    amount DECIMAL(15, 2) NOT NULL,
    transaction_type ENUM('TRANSFER', 'DEPOSIT', 'WITHDRAWAL') NOT NULL DEFAULT 'TRANSFER',
    timestamp TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    status ENUM('SUCCESS', 'FAILED', 'PENDING') NOT NULL DEFAULT 'SUCCESS',
    CONSTRAINT fk_tx_sender FOREIGN KEY (sender_account)
        REFERENCES accounts (account_number) ON DELETE RESTRICT,
    CONSTRAINT fk_tx_receiver FOREIGN KEY (receiver_account)
        REFERENCES accounts (account_number) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
"""


def create_database_and_tables(config=None, db_name=DB_NAME):
    """
    Connects to MySQL server, creates the database if absent, and creates normalized tables.
    """
    if config is None:
        config = DB_CONFIG.copy()

    conn = None
    cursor = None

    print("\n=======================================================")
    print("         NovaBank CLI - Database Setup")
    print("=======================================================")
    print(f"[*] Target Host: {config['host']}:{config['port']}")
    print(f"[*] DB User    : {config['user']}")
    print(f"[*] Database   : {db_name}")
    print("-------------------------------------------------------")

    try:
        # Step 1: Connect to MySQL server (without selecting a database)
        print("[*] Connecting to MySQL instance...")
        conn = mysql.connector.connect(**config)
        cursor = conn.cursor()

        # Step 2: Create Database
        print(f"[*] Ensuring database `{db_name}` exists...")
        cursor.execute(
            f"CREATE DATABASE IF NOT EXISTS `{db_name}` "
            f"CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;"
        )
        print(f"[+] Database `{db_name}` is ready.")

        # Step 3: Switch to target database
        conn.database = db_name

        # Step 4: Create tables in dependency order
        for table_name, ddl_query in TABLES.items():
            print(f"[*] Creating table `{table_name}`...")
            cursor.execute(ddl_query)
            print(f"[+] Table `{table_name}` successfully initialized.")

        conn.commit()
        print("\n[SUCCESS] Database and all relational schemas established successfully!")
        return True

    except Error as e:
        print(f"\n[ERROR] MySQL Setup Error ({e.errno}): {e.msg}", file=sys.stderr)
        if conn:
            conn.rollback()
        return False

    except Exception as e:
        print(f"\n[ERROR] Unexpected error during database setup: {e}", file=sys.stderr)
        if conn:
            conn.rollback()
        return False

    finally:
        # Step 5: Always release resources safely
        if cursor is not None:
            cursor.close()
        if conn is not None and conn.is_connected():
            conn.close()
            print("[*] Database connection closed safely.")


if __name__ == "__main__":
    success = create_database_and_tables()
    sys.exit(0 if success else 1)
