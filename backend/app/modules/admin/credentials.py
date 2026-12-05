"""Generate a password hash without placing the plaintext password in shell history."""
from getpass import getpass
from app.modules.accounts.security import hash_password


def main():
    password = getpass('Admin password (12–128 characters): ')
    if not 12 <= len(password) <= 128 or password != getpass('Confirm password: '):
        raise SystemExit('Password length invalid or confirmation did not match.')
    print(hash_password(password))


if __name__ == '__main__':
    main()
