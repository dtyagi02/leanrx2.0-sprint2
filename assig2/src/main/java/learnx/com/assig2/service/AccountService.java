package learnx.com.assig2.service;

import learnx.com.assig2.model.Role;
import learnx.com.assig2.model.UserAccount;
import learnx.com.assig2.repository.UserAccountRepository;
import org.springframework.security.core.userdetails.User;
import org.springframework.security.core.userdetails.UserDetails;
import org.springframework.security.core.userdetails.UserDetailsService;
import org.springframework.security.core.userdetails.UsernameNotFoundException;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class AccountService implements UserDetailsService {
    private final UserAccountRepository accounts;
    private final PasswordEncoder passwordEncoder;

    public AccountService(UserAccountRepository accounts, PasswordEncoder passwordEncoder) {
        this.accounts = accounts;
        this.passwordEncoder = passwordEncoder;
    }

    @Override
    public UserDetails loadUserByUsername(String username) throws UsernameNotFoundException {
        UserAccount account = accounts.findByUsernameIgnoreCase(username)
                .orElseThrow(() -> new UsernameNotFoundException("Invalid credentials"));
        return User.withUsername(account.getUsername())
                .password(account.getPasswordHash())
                .roles(account.getRole().name())
                .accountLocked(account.isBlocked())
                .build();
    }

    @Transactional
    public UserAccount setBlocked(Long userId, boolean blocked) {
        UserAccount account = accounts.findById(userId)
                .orElseThrow(() -> new UsernameNotFoundException("Account not found"));
        account.setBlocked(blocked);
        return accounts.save(account);
    }

    @Transactional
    public UserAccount registerStudent(String name, String username, String password) {
        String normalizedUsername = username.trim().toLowerCase();
        if (normalizedUsername.length() < 3 || normalizedUsername.length() > 30) {
            throw new IllegalArgumentException("Username must be between 3 and 30 characters");
        }
        if (accounts.existsByUsernameIgnoreCase(normalizedUsername)) {
            throw new IllegalArgumentException("An account with that username already exists");
        }
        UserAccount account = new UserAccount();
        account.setName(name.trim());
        account.setUsername(normalizedUsername);
        account.setPasswordHash(passwordEncoder.encode(password));
        account.setRole(Role.STUDENT);
        return accounts.save(account);
    }

    public UserAccount findByUsername(String username) {
        return accounts.findByUsernameIgnoreCase(username)
                .orElseThrow(() -> new UsernameNotFoundException("Account not found"));
    }
}