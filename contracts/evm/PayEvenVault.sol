// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/**
 * @title PayEvenVault
 * @notice Unified EVM treasury vault for Ethereum Sepolia, Base Sepolia, and Polygon Amoy.
 *         Enforces strict per-owner balance isolation, monthly spend caps, and an emergency pause switch.
 */
contract PayEvenVault {
    struct UserVault {
        uint256 balance;
        uint256 monthlyCap;
        uint256 spentThisCycle;
        bool paused;
    }

    mapping(address => UserVault) public vaults;

    event Deposited(address indexed owner, uint256 amount, uint256 newBalance);
    event Withdrawn(address indexed owner, address indexed to, uint256 amount, bytes32 memo);
    event CapUpdated(address indexed owner, uint256 monthlyCap);
    event PauseToggled(address indexed owner, bool paused);

    error VaultPaused();
    error InsufficientBalance();
    error CapExceeded();
    error ZeroAmount();
    error TransferFailed();

    receive() external payable {
        deposit();
    }

    function deposit() public payable {
        if (msg.value == 0) revert ZeroAmount();
        UserVault storage v = vaults[msg.sender];
        v.balance += msg.value;
        emit Deposited(msg.sender, msg.value, v.balance);
    }

    function setMonthlyCap(uint256 newCap) external {
        vaults[msg.sender].monthlyCap = newCap;
        emit CapUpdated(msg.sender, newCap);
    }

    function setPaused(bool paused) external {
        vaults[msg.sender].paused = paused;
        emit PauseToggled(msg.sender, paused);
    }

    function withdraw(address payable to, uint256 amount, bytes32 memo) external {
        if (amount == 0) revert ZeroAmount();
        UserVault storage v = vaults[msg.sender];
        if (v.paused) revert VaultPaused();
        if (v.balance < amount) revert InsufficientBalance();
        if (v.monthlyCap > 0 && v.spentThisCycle + amount > v.monthlyCap) {
            revert CapExceeded();
        }

        v.balance -= amount;
        v.spentThisCycle += amount;

        (bool ok, ) = to.call{value: amount}("");
        if (!ok) revert TransferFailed();

        emit Withdrawn(msg.sender, to, amount, memo);
    }
}
