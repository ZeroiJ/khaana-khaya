"""
NovaBank CLI - Production-Grade Banking Terminal Application
Implements IAM, Account Overview, Beneficiary Management, ACID Transfer Engine,
and Transaction Statement Ledger.
"""

import os
import sys
import getpass
import hashlib
import hmac
from decimal import Decimal, InvalidOperation
from datetime import datetime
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

PBKDF2_ITERATIONS = 100_000

# ANSI Color Codes for Terminal UI
class UI:
    RESET = "\033[0m"
    BOLD = "\033[1m"
    DIM = "\033[2m"
    CYAN = "\033[96m"
    GREEN = "\033[92m"
    YELLOW = "\033[93m"
    RED = "\033[91m"
    BLUE = "\033[94m"
    MAGENTA = "\033[95m"

    @classmethod
    def banner(cls, text: str, width: int = 65) -> str:
        line = "=" * width
        return f"{cls.CYAN}{cls.BOLD}\n{line}\n  {text.center(width - 4)}\n{line}{cls.RESET}"

    @classmethod
    def section(cls, text: str, width: int = 65) -> str:
        line = "-" * width
        return f"{cls.BLUE}{cls.BOLD}\n--- {text} {line[len(text) + 5:]}{cls.RESET}"

    @classmethod
    def success(cls, text: str) -> str:
        return f"{cls.GREEN}[SUCCESS] {text}{cls.RESET}"

    @classmethod
    def warning(cls, text: str) -> str:
        return f"{cls.YELLOW}[WARNING] {text}{cls.RESET}"

    @classmethod
    def error(cls, text: str) -> str:
        return f"{cls.RED}[ERROR] {text}{cls.RESET}"

    @classmethod
    def info(cls, text: str) -> str:
        return f"{cls.CYAN}[*] {text}{cls.RESET}"


def get_db_connection():
    """
    Establishes and returns a fresh MySQL connection.
    Autocommit is kept False by default for transactional integrity.
    """
    try:
        conn = mysql.connector.connect(**DB_CONFIG)
        conn.autocommit = False
        return conn
    except Error as e:
        print(UI.error(f"Cannot connect to MySQL database ({e.errno}): {e.msg}"))
        return None


def verify_password(plain_password: str, stored_hash: str) -> bool:
    """
    Verifies a plaintext password against a salt$hash PBKDF2 string in constant time.
    """
    try:
        if "$" not in stored_hash:
            return False
        salt, key = stored_hash.split("$", 1)
        recomputed = hashlib.pbkdf2_hmac(
            "sha256",
            plain_password.encode("utf-8"),
            salt.encode("utf-8"),
            PBKDF2_ITERATIONS,
        ).hex()
        return hmac.compare_digest(key, recomputed)
    except Exception:
        return False


def get_input(prompt_text: str, allow_empty: bool = False) -> str:
    """
    Helper to obtain stripped user input with empty validation.
    """
    while True:
        try:
            val = input(f"{UI.BOLD}{prompt_text}{UI.RESET}").strip()
            if not val and not allow_empty:
                print(UI.warning("Input cannot be blank. Please try again."))
                continue
            return val
        except (KeyboardInterrupt, EOFError):
            print("\n" + UI.info("Operation aborted by user."))
            return ""


def get_decimal_amount(prompt_text: str) -> Decimal | None:
    """
    Validates and parses a positive monetary amount rounded to 2 decimal places.
    """
    while True:
        raw = get_input(prompt_text, allow_empty=True)
        if not raw:
            return None
        try:
            amount = Decimal(raw)
            # Check positive and precision
            if amount <= Decimal("0.00"):
                print(UI.warning("Transfer amount must be strictly greater than $0.00."))
                continue
            # Ensure no more than 2 decimal places
            if amount.as_tuple().exponent < -2:
                print(UI.warning("Amount cannot have more than 2 decimal places."))
                continue
            return amount.quantize(Decimal("0.01"))
        except InvalidOperation:
            print(UI.error("Invalid monetary value. Please enter a valid number (e.g. 150.00)."))


class NovaBankSession:
    """
    Encapsulates the logged-in user state and handles all banking operations.
    """

    def __init__(self, user_id: int, username: str, full_name: str, account: dict):
        self.user_id = user_id
        self.username = username
        self.full_name = full_name
        self.account_number = account["account_number"]
        self.account_id = account["id"]

    # -------------------------------------------------------------------------
    # US-02: Account Overview
    # -------------------------------------------------------------------------
    def show_account_overview(self):
        """
        Fetches and displays live account balance, status, daily limit, and today's spent limit.
        """
        conn = get_db_connection()
        if not conn:
            return

        cursor = None
        try:
            cursor = conn.cursor(dictionary=True)

            # Fetch account record
            cursor.execute(
                """
                SELECT account_number, balance, daily_limit, status, created_at
                FROM accounts
                WHERE account_number = %s;
                """,
                (self.account_number,),
            )
            account_data = cursor.fetchone()

            if not account_data:
                print(UI.error("Account information could not be retrieved."))
                return

            # Compute utilized daily limit for today's successful outgoing transfers
            cursor.execute(
                """
                SELECT COALESCE(SUM(amount), 0.00) AS spent_today
                FROM transactions
                WHERE sender_account = %s
                  AND status = 'SUCCESS'
                  AND DATE(timestamp) = CURRENT_DATE();
                """,
                (self.account_number,),
            )
            spent_row = cursor.fetchone()
            spent_today = Decimal(str(spent_row["spent_today"]))
            balance = Decimal(str(account_data["balance"]))
            daily_limit = Decimal(str(account_data["daily_limit"]))
            remaining_limit = max(Decimal("0.00"), daily_limit - spent_today)

            status_color = UI.GREEN if account_data["status"] == "ACTIVE" else UI.RED

            print(UI.banner("ACCOUNT OVERVIEW"))
            print(f"  Account Holder   : {UI.BOLD}{self.full_name}{UI.RESET}")
            print(f"  Account Number   : {UI.BOLD}{account_data['account_number']}{UI.RESET}")
            print(f"  Account Status   : {status_color}{account_data['status']}{UI.RESET}")
            print(f"  Available Balance: {UI.GREEN}{UI.BOLD}${balance:,.2f}{UI.RESET}")
            print("  " + "-" * 50)
            print(f"  Daily Limit      : ${daily_limit:,.2f}")
            print(f"  Spent Today      : ${spent_today:,.2f}")
            print(f"  Remaining Limit  : {UI.CYAN}${remaining_limit:,.2f}{UI.RESET}")
            print("  " + "-" * 50)

        except Error as e:
            print(UI.error(f"Database query failed: {e.msg}"))
        finally:
            if cursor:
                cursor.close()
            if conn and conn.is_connected():
                conn.close()

    # -------------------------------------------------------------------------
    # US-03: Beneficiaries Management
    # -------------------------------------------------------------------------
    def manage_beneficiaries(self):
        """
        Submenu to list registered beneficiaries or add a new verified beneficiary.
        """
        while True:
            print(UI.section("BENEFICIARY MANAGEMENT"))
            print("  [1] List Registered Beneficiaries")
            print("  [2] Register New Beneficiary")
            print("  [3] Return to Main Menu")

            choice = get_input("\nSelect an option [1-3]: ")
            if choice == "1":
                self._list_beneficiaries()
            elif choice == "2":
                self._add_beneficiary()
            elif choice == "3":
                break
            else:
                print(UI.warning("Invalid option. Please choose between 1 and 3."))

    def _list_beneficiaries(self) -> list:
        """
        Lists and returns all beneficiaries registered to the active user.
        """
        conn = get_db_connection()
        if not conn:
            return []

        cursor = None
        beneficiaries = []
        try:
            cursor = conn.cursor(dictionary=True)
            cursor.execute(
                """
                SELECT b.id, b.beneficiary_account_number, b.beneficiary_name, b.created_at,
                       a.status AS account_status
                FROM beneficiaries b
                LEFT JOIN accounts a ON b.beneficiary_account_number = a.account_number
                WHERE b.user_id = %s
                ORDER BY b.created_at ASC;
                """,
                (self.user_id,),
            )
            beneficiaries = cursor.fetchall()

            print(UI.banner("REGISTERED BENEFICIARIES"))
            if not beneficiaries:
                print("  No beneficiaries registered yet.")
                print("  Use option [2] to add trusted transfer recipients.")
                return []

            print(
                f"  {'#':<3} | {'Beneficiary Name':<22} | {'Account Number':<16} | {'Status':<10} | {'Registered On':<12}"
            )
            print("  " + "-" * 72)
            for idx, b in enumerate(beneficiaries, start=1):
                status = b["account_status"] or "UNKNOWN"
                status_color = UI.GREEN if status == "ACTIVE" else UI.RED
                date_str = b["created_at"].strftime("%Y-%m-%d") if b["created_at"] else "N/A"
                print(
                    f"  {idx:<3} | {b['beneficiary_name'][:20]:<22} | "
                    f"{b['beneficiary_account_number']:<16} | "
                    f"{status_color}{status:<10}{UI.RESET} | {date_str:<12}"
                )
            print("  " + "-" * 72)
            return beneficiaries

        except Error as e:
            print(UI.error(f"Failed to query beneficiaries: {e.msg}"))
            return []
        finally:
            if cursor:
                cursor.close()
            if conn and conn.is_connected():
                conn.close()

    def _add_beneficiary(self):
        """
        Validates target account existence and registers beneficiary in the database.
        """
        print(UI.section("REGISTER NEW BENEFICIARY"))
        dest_acc = get_input("Enter Destination Account Number (e.g. ACC10002002): ")
        if not dest_acc:
            return

        if dest_acc.upper() == self.account_number.upper():
            print(UI.warning("You cannot register your own account as a beneficiary."))
            return

        beneficiary_nickname = get_input("Enter Beneficiary Display Name / Nickname: ")
        if not beneficiary_nickname:
            return

        conn = get_db_connection()
        if not conn:
            return

        cursor = None
        try:
            cursor = conn.cursor(dictionary=True)

            # Step 1: Validate account exists and is ACTIVE
            cursor.execute(
                """
                SELECT a.account_number, a.status, u.full_name
                FROM accounts a
                JOIN users u ON a.user_id = u.id
                WHERE a.account_number = %s;
                """,
                (dest_acc,),
            )
            dest_info = cursor.fetchone()

            if not dest_info:
                print(UI.error(f"Account '{dest_acc}' does not exist in NovaBank registry."))
                return

            if dest_info["status"] != "ACTIVE":
                print(UI.error(f"Account '{dest_acc}' is {dest_info['status']}. Beneficiaries must be ACTIVE."))
                return

            # Step 2: Check for existing beneficiary registration
            cursor.execute(
                """
                SELECT id FROM beneficiaries
                WHERE user_id = %s AND beneficiary_account_number = %s;
                """,
                (self.user_id, dest_acc),
            )
            if cursor.fetchone():
                print(UI.warning(f"Account '{dest_acc}' is already in your beneficiary list."))
                return

            # Step 3: Insert new beneficiary
            cursor.execute(
                """
                INSERT INTO beneficiaries (user_id, beneficiary_account_number, beneficiary_name)
                VALUES (%s, %s, %s);
                """,
                (self.user_id, dest_acc, beneficiary_nickname),
            )
            conn.commit()

            print(UI.success(f"Beneficiary '{beneficiary_nickname}' ({dest_acc}) registered successfully!"))
            print(f"  Owner Verified: {dest_info['full_name']}")

        except Error as e:
            if conn:
                conn.rollback()
            print(UI.error(f"Failed to register beneficiary: {e.msg}"))
        finally:
            if cursor:
                cursor.close()
            if conn and conn.is_connected():
                conn.close()

    # -------------------------------------------------------------------------
    # US-04: Transfer Engine (Strict ACID Compliance)
    # -------------------------------------------------------------------------
    def transfer_funds(self):
        """
        Executes intra-bank funds transfer with strict ACID guarantees:
        - conn.start_transaction()
        - Deterministic row locking (SELECT ... FOR UPDATE) to prevent concurrency deadlocks
        - Business validation (Active accounts, sufficient balance, daily transfer limits)
        - Atomic double-entry balance updates and ledger transaction logging
        - conn.rollback() on any error/check violation
        - conn.commit() on success
        """
        print(UI.banner("FUNDS TRANSFER ENGINE"))

        # Step 1: Select or enter recipient account
        print("Transfer Options:")
        print("  [1] Select from Registered Beneficiaries")
        print("  [2] Enter Account Number Manually")
        print("  [3] Cancel")

        choice = get_input("\nChoose recipient method [1-3]: ")
        dest_account = None

        if choice == "1":
            b_list = self._list_beneficiaries()
            if not b_list:
                return
            sel_idx = get_input(f"\nEnter beneficiary number [1-{len(b_list)}]: ")
            if not sel_idx.isdigit() or int(sel_idx) < 1 or int(sel_idx) > len(b_list):
                print(UI.warning("Invalid selection."))
                return
            dest_account = b_list[int(sel_idx) - 1]["beneficiary_account_number"]

        elif choice == "2":
            dest_account = get_input("Enter Destination Account Number: ")
            if not dest_account:
                return
        elif choice == "3":
            print(UI.info("Transfer cancelled."))
            return
        else:
            print(UI.warning("Invalid choice."))
            return

        # Basic validations
        if dest_account.upper() == self.account_number.upper():
            print(UI.error("Intra-account transfer to yourself is not permitted."))
            return

        # Step 2: Prompt transfer amount
        amount = get_decimal_amount("Enter Transfer Amount ($): ")
        if amount is None:
            print(UI.info("Transfer cancelled."))
            return

        # Step 3: Confirmation Dialog
        print(UI.section("TRANSFER CONFIRMATION"))
        print(f"  Sender Account   : {self.account_number}")
        print(f"  Receiver Account : {dest_account}")
        print(f"  Transfer Amount  : {UI.BOLD}${amount:,.2f}{UI.RESET}")
        confirm = get_input("Proceed with this transfer? [yes/NO]: ", allow_empty=True).lower()
        if confirm not in ("y", "yes"):
            print(UI.info("Transfer cancelled by user."))
            return

        # Step 4: ACID Transaction Execution
        conn = get_db_connection()
        if not conn:
            return

        cursor = None
        try:
            # Explicitly begin database transaction
            conn.start_transaction()
            cursor = conn.cursor(dictionary=True)

            # Deadlock prevention: Lock sender & receiver rows in deterministic alphabetical order
            accounts_to_lock = sorted([self.account_number, dest_account])
            locked_accounts = {}

            for acc_num in accounts_to_lock:
                cursor.execute(
                    """
                    SELECT account_number, balance, daily_limit, status
                    FROM accounts
                    WHERE account_number = %s
                    FOR UPDATE;
                    """,
                    (acc_num,),
                )
                row = cursor.fetchone()
                if row:
                    locked_accounts[acc_num] = row

            # Verify sender account exists in locked set
            sender_info = locked_accounts.get(self.account_number)
            if not sender_info:
                raise ValueError("Sender account not found.")

            if sender_info["status"] != "ACTIVE":
                raise ValueError(f"Sender account is {sender_info['status']}. Transfers not permitted.")

            # Verify receiver account exists in locked set
            receiver_info = locked_accounts.get(dest_account)
            if not receiver_info:
                raise ValueError(f"Destination account '{dest_account}' does not exist.")

            if receiver_info["status"] != "ACTIVE":
                raise ValueError(f"Destination account '{dest_account}' is not ACTIVE.")

            sender_balance = Decimal(str(sender_info["balance"]))
            sender_limit = Decimal(str(sender_info["daily_limit"]))

            # Verify balance sufficiency
            if sender_balance < amount:
                # Log failed attempt for audit ledger
                cursor.execute(
                    """
                    INSERT INTO transactions (sender_account, receiver_account, amount, transaction_type, status)
                    VALUES (%s, %s, %s, 'TRANSFER', 'FAILED');
                    """,
                    (self.account_number, dest_account, amount),
                )
                conn.commit()
                print(UI.error(f"Insufficient funds! Current balance: ${sender_balance:,.2f}, Requested: ${amount:,.2f}"))
                return

            # Verify daily limit
            cursor.execute(
                """
                SELECT COALESCE(SUM(amount), 0.00) AS spent_today
                FROM transactions
                WHERE sender_account = %s
                  AND status = 'SUCCESS'
                  AND DATE(timestamp) = CURRENT_DATE();
                """,
                (self.account_number,),
            )
            spent_row = cursor.fetchone()
            spent_today = Decimal(str(spent_row["spent_today"]))

            if spent_today + amount > sender_limit:
                rem_limit = max(Decimal("0.00"), sender_limit - spent_today)
                print(UI.error(
                    f"Daily transfer limit exceeded! Daily limit: ${sender_limit:,.2f}, "
                    f"Already spent: ${spent_today:,.2f}, Remaining limit: ${rem_limit:,.2f}"
                ))
                conn.rollback()
                return

            # Atomic Balance Update 1: Deduct from Sender
            cursor.execute(
                """
                UPDATE accounts
                SET balance = balance - %s
                WHERE account_number = %s;
                """,
                (amount, self.account_number),
            )

            # Atomic Balance Update 2: Credit to Receiver
            cursor.execute(
                """
                UPDATE accounts
                SET balance = balance + %s
                WHERE account_number = %s;
                """,
                (amount, dest_account),
            )

            # Atomic Ledger Insertion: Record Transaction
            cursor.execute(
                """
                INSERT INTO transactions (sender_account, receiver_account, amount, transaction_type, status)
                VALUES (%s, %s, %s, 'TRANSFER', 'SUCCESS');
                """,
                (self.account_number, dest_account, amount),
            )
            tx_id = cursor.lastrowid

            # Commit the atomic transaction
            conn.commit()

            new_balance = sender_balance - amount
            now_str = datetime.now().strftime("%Y-%m-%d %H:%M:%S")

            print(UI.banner("TRANSACTION RECEIPT"))
            print(f"  Transaction ID   : #{tx_id}")
            print(f"  Timestamp        : {now_str}")
            print(f"  Sender Account   : {self.account_number}")
            print(f"  Receiver Account : {dest_account}")
            print(f"  Amount Sent      : {UI.GREEN}${amount:,.2f}{UI.RESET}")
            print(f"  New Balance      : {UI.BOLD}${new_balance:,.2f}{UI.RESET}")
            print(f"  Status           : {UI.GREEN}SUCCESS (ACID Committed){UI.RESET}")
            print("  " + "-" * 55)

        except ValueError as ve:
            if conn:
                conn.rollback()
            print(UI.error(f"Transfer validation error: {ve}"))
        except Error as db_err:
            if conn:
                conn.rollback()
            print(UI.error(f"Database error during funds transfer (Rolled Back): {db_err.msg}"))
        except Exception as ex:
            if conn:
                conn.rollback()
            print(UI.error(f"Unexpected error (Transaction Rolled Back): {ex}"))
        finally:
            if cursor:
                cursor.close()
            if conn and conn.is_connected():
                conn.close()

    # -------------------------------------------------------------------------
    # US-05: Ledger & Historical Statements
    # -------------------------------------------------------------------------
    def view_transaction_ledger(self, page_size: int = 5):
        """
        Displays paginated transaction history for the active account.
        """
        conn = get_db_connection()
        if not conn:
            return

        cursor = None
        try:
            cursor = conn.cursor(dictionary=True)

            # Count total transactions for this account
            cursor.execute(
                """
                SELECT COUNT(*) as total_count
                FROM transactions
                WHERE sender_account = %s OR receiver_account = %s;
                """,
                (self.account_number, self.account_number),
            )
            total_count = cursor.fetchone()["total_count"]

            if total_count == 0:
                print(UI.banner("TRANSACTION LEDGER"))
                print("  No transactions found for this account.")
                return

            total_pages = (total_count + page_size - 1) // page_size
            current_page = 1

            while True:
                offset = (current_page - 1) * page_size
                cursor.execute(
                    """
                    SELECT id, sender_account, receiver_account, amount,
                           transaction_type, timestamp, status
                    FROM transactions
                    WHERE sender_account = %s OR receiver_account = %s
                    ORDER BY timestamp DESC, id DESC
                    LIMIT %s OFFSET %s;
                    """,
                    (self.account_number, self.account_number, page_size, offset),
                )
                rows = cursor.fetchall()

                print(UI.banner(f"ACCOUNT STATEMENT (Page {current_page} of {total_pages})"))
                print(
                    f"  {'TX ID':<7} | {'Date/Time':<19} | {'Type':<8} | {'Counterparty':<15} | "
                    f"{'Direction':<8} | {'Amount':<12} | {'Status':<8}"
                )
                print("  " + "-" * 90)

                for r in rows:
                    is_debit = (r["sender_account"] == self.account_number)
                    if is_debit:
                        direction = f"{UI.RED}DEBIT{UI.RESET}"
                        counterparty = f"To: {r['receiver_account']}"
                        amt_str = f"{UI.RED}-${Decimal(str(r['amount'])):,.2f}{UI.RESET}"
                    else:
                        direction = f"{UI.GREEN}CREDIT{UI.RESET}"
                        counterparty = f"From: {r['sender_account']}"
                        amt_str = f"{UI.GREEN}+${Decimal(str(r['amount'])):,.2f}{UI.RESET}"

                    status_color = UI.GREEN if r["status"] == "SUCCESS" else UI.RED
                    status_str = f"{status_color}{r['status']:<8}{UI.RESET}"
                    time_str = r["timestamp"].strftime("%Y-%m-%d %H:%M") if r["timestamp"] else "N/A"

                    print(
                        f"  #{r['id']:<6} | {time_str:<19} | {r['transaction_type']:<8} | "
                        f"{counterparty:<15} | {direction:<17} | {amt_str:<21} | {status_str}"
                    )
                print("  " + "-" * 90)
                print(f"  Showing records {offset + 1}-{min(offset + page_size, total_count)} of {total_count}")

                # Pagination controls
                nav_options = []
                if current_page > 1:
                    nav_options.append("[P] Previous")
                if current_page < total_pages:
                    nav_options.append("[N] Next")
                nav_options.append("[M] Return to Menu")

                prompt = f"  Options: {' | '.join(nav_options)}: "
                cmd = get_input(prompt, allow_empty=True).upper()

                if cmd == "N" and current_page < total_pages:
                    current_page += 1
                elif cmd == "P" and current_page > 1:
                    current_page -= 1
                elif cmd in ("M", ""):
                    break
                else:
                    print(UI.warning("Invalid navigation command."))

        except Error as e:
            print(UI.error(f"Failed to fetch transaction records: {e.msg}"))
        finally:
            if cursor:
                cursor.close()
            if conn and conn.is_connected():
                conn.close()


# -----------------------------------------------------------------------------
# US-01: IAM (Authentication & Session Orchestration)
# -----------------------------------------------------------------------------
def authenticate_user() -> NovaBankSession | None:
    """
    Prompts for credentials, verifies password hash, and retrieves active account.
    """
    print(UI.banner("NOVABANK SECURE LOGIN"))
    username = get_input("Username: ")
    if not username:
        return None

    try:
        password = getpass.getpass(f"{UI.BOLD}Password: {UI.RESET}")
    except (KeyboardInterrupt, EOFError):
        print("\n" + UI.info("Login cancelled."))
        return None

    if not password:
        print(UI.warning("Password cannot be blank."))
        return None

    conn = get_db_connection()
    if not conn:
        return None

    cursor = None
    try:
        cursor = conn.cursor(dictionary=True)

        # 1. Fetch user credentials
        cursor.execute(
            """
            SELECT id, username, password_hash, full_name
            FROM users
            WHERE username = %s;
            """,
            (username,),
        )
        user_row = cursor.fetchone()

        if not user_row or not verify_password(password, user_row["password_hash"]):
            print(UI.error("Invalid username or password."))
            return None

        # 2. Fetch linked bank accounts
        cursor.execute(
            """
            SELECT id, account_number, balance, daily_limit, status
            FROM accounts
            WHERE user_id = %s
            ORDER BY id ASC;
            """,
            (user_row["id"],),
        )
        accounts = cursor.fetchall()

        if not accounts:
            print(UI.error("No bank account linked to this user profile. Contact bank support."))
            return None

        # Select primary account (or prompt if multiple exist)
        selected_account = accounts[0]
        if len(accounts) > 1:
            print(UI.section("SELECT ACTIVE ACCOUNT"))
            for i, acc in enumerate(accounts, 1):
                print(f"  [{i}] {acc['account_number']} (Status: {acc['status']}, Balance: ${acc['balance']:,.2f})")
            acc_choice = get_input(f"Choose account [1-{len(accounts)}]: ")
            if acc_choice.isdigit() and 1 <= int(acc_choice) <= len(accounts):
                selected_account = accounts[int(acc_choice) - 1]

        session = NovaBankSession(
            user_id=user_row["id"],
            username=user_row["username"],
            full_name=user_row["full_name"],
            account=selected_account,
        )

        print(UI.success(f"Welcome back, {session.full_name}!"))
        return session

    except Error as e:
        print(UI.error(f"Authentication query error: {e.msg}"))
        return None
    finally:
        if cursor:
            cursor.close()
        if conn and conn.is_connected():
            conn.close()


def run_session_loop(session: NovaBankSession):
    """
    Main banking menu loop once user is authenticated.
    """
    while True:
        print(UI.banner(f"NOVABANK PORTAL | {session.full_name} ({session.account_number})"))
        print("  [1] Account Overview & Limits")
        print("  [2] Manage Beneficiaries")
        print("  [3] Transfer Funds (ACID Engine)")
        print("  [4] Transaction Statement & Ledger")
        print("  [5] Logout")

        choice = get_input("\nSelect an action [1-5]: ")

        if choice == "1":
            session.show_account_overview()
        elif choice == "2":
            session.manage_beneficiaries()
        elif choice == "3":
            session.transfer_funds()
        elif choice == "4":
            session.view_transaction_ledger()
        elif choice == "5":
            print(UI.info(f"Logging out of session for {session.username}..."))
            break
        else:
            print(UI.warning("Invalid choice. Please select an option from 1 to 5."))

        # Pause before repainting menu for readability
        get_input("\nPress [Enter] to continue...", allow_empty=True)


def main():
    """
    Root application lifecycle loop.
    """
    print(UI.banner("WELCOME TO NOVABANK CLI"))
    print("  Enterprise Banking Terminal | Production Grade")

    while True:
        print(UI.section("MAIN MENU"))
        print("  [1] Login to NovaBank")
        print("  [2] Exit Application")

        main_choice = get_input("\nSelect option [1-2]: ")

        if main_choice == "1":
            session = authenticate_user()
            if session:
                run_session_loop(session)
        elif main_choice == "2":
            print(UI.banner("Thank you for choosing NovaBank. Goodbye!"))
            sys.exit(0)
        else:
            print(UI.warning("Invalid option. Please enter 1 or 2."))


if __name__ == "__main__":
    try:
        main()
    except (KeyboardInterrupt, EOFError):
        print("\n\n" + UI.info("Application terminated by user."))
        sys.exit(0)
