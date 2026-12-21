import bcrypt from "bcrypt";
import jwt from "jsonwebtoken";
import { User } from "../models/User/userModel.js";
import { OTP } from "../models/otpModel.js";
import { TempUser } from "../models/tempUserModel.js";
import { sendSMS } from "../utils/sendSmsService.js";
import { sendOtpEmail } from "../utils/sendEmail.js";

// A sign-up/login identifier is either a Bangladeshi mobile number or an email address.
// OTP and TempUser keep it in their `phone` field (existing indexes), whichever kind it is.
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const BD_PHONE_RE = /^(?:\+?88)?(01[3-9]\d{8})$/;

export const parseContact = (raw) => {
  const value = String(raw ?? "").trim();
  if (!value) return null;
  if (value.includes("@")) {
    const email = value.toLowerCase();
    return EMAIL_RE.test(email) ? { channel: "email", key: email, userQuery: { email } } : null;
  }
  const match = value.replace(/[\s-]/g, "").match(BD_PHONE_RE);
  return match ? { channel: "sms", key: match[1], userQuery: { phone: Number(match[1]) } } : null;
};

const contactFrom = (body) => parseContact(body.contact ?? body.identifier ?? body.email ?? body.phone);

const generateOtp = () => Math.floor(100000 + Math.random() * 900000).toString();

const deliverOtp = async (contact, otp, purpose = "verify") => {
  if (contact.channel === "email") return sendOtpEmail(contact.key, otp, purpose);
  return sendSMS(contact.key, `Your verification code is: ${otp} -School of Robotics`);
};

const MAX_OTP_ATTEMPTS = 5;

// Checks a code without using it up. Wrong guesses are counted; after MAX_OTP_ATTEMPTS the code is discarded.
const checkOtp = async (key, otp) => {
  const otpData = await OTP.findOne({ phone: key });
  if (!otpData) return { ok: false, message: "OTP expired or not found" };
  if (otpData.otp !== String(otp ?? "").trim()) {
    const attempts = (otpData.attempts || 0) + 1;
    if (attempts >= MAX_OTP_ATTEMPTS) {
      await OTP.deleteOne({ _id: otpData._id });
      return { ok: false, message: "Too many wrong attempts. Please request a new code." };
    }
    await OTP.updateOne({ _id: otpData._id }, { $set: { attempts } });
    return { ok: false, message: `Invalid OTP (${MAX_OTP_ATTEMPTS - attempts} attempts left)` };
  }
  return { ok: true };
};

const storeAndSendOtp = async (contact, purpose) => {
  const otp = generateOtp();
  await OTP.findOneAndUpdate(
    { phone: contact.key },
    { phone: contact.key, otp, attempts: 0, createdAt: new Date() },
    { upsert: true, new: true }
  );
  await deliverOtp(contact, otp, purpose);
};

// Register a new user (mobile number or email). The account is created only after the code is verified.
// The password may be sent now, or later with the code (code-first sign-up: send code -> check code -> set password).
export const registerUser = async (req, res) => {
  try {
    const { name, password } = req.body;
    const contact = contactFrom(req.body);

    if (!name || !contact) {
      return res.status(400).json({ message: "Please provide your name and a valid mobile number or email" });
    }

    if (password && password.length < 8) {
      return res.status(400).json({ message: "Password must be at least 8 characters long" });
    }

    if (await User.exists(contact.userQuery)) {
      return res.status(400).json({
        message: contact.channel === "email" ? "An account with this email already exists" : "User with this phone number already exists",
      });
    }

    // Keep the sign-up details (password already hashed) until the code is verified
    await TempUser.findOneAndUpdate(
      { phone: contact.key },
      { name, phone: contact.key, password: password ? await bcrypt.hash(password, 10) : null, createdAt: new Date() },
      { upsert: true, new: true }
    );

    await storeAndSendOtp(contact, "verify");

    res.status(200).json({
      success: true,
      channel: contact.channel,
      contact: contact.key,
      message: contact.channel === "email" ? "Verification code sent to your email." : "OTP sent successfully. Please verify to complete registration.",
    });
  } catch (error) {
    console.error("Register error:", error);
    res.status(500).json({ message: error.message?.startsWith("Failed to send") ? error.message : "Server error during registration" });
  }
};

// Send a new code for a pending registration
export const resendOtp = async (req, res) => {
  try {
    const contact = contactFrom(req.body);
    if (!contact) return res.status(400).json({ message: "A valid mobile number or email is required" });

    if (!(await TempUser.exists({ phone: contact.key }))) {
      return res.status(400).json({ message: "Registration session expired. Please register again." });
    }

    await storeAndSendOtp(contact, "verify");
    res.status(200).json({ success: true, message: "A new code has been sent." });
  } catch (error) {
    console.error("Resend OTP error:", error);
    res.status(500).json({ message: "Failed to resend the code" });
  }
};

// Check a code before asking for a password (sign-up step 2 and password reset). Does not use the code up.
export const checkOtpCode = async (req, res) => {
  try {
    const contact = contactFrom(req.body);
    if (!contact || !req.body.otp) {
      return res.status(400).json({ message: "Mobile number or email and the code are required" });
    }
    const result = await checkOtp(contact.key, req.body.otp);
    if (!result.ok) return res.status(400).json({ message: result.message });
    res.status(200).json({ success: true, message: "Code verified" });
  } catch (error) {
    console.error("Check OTP error:", error);
    res.status(500).json({ message: "Server error while checking the code" });
  }
};

export const verifyOtp = async (req, res) => {
  try {
    const { otp, password } = req.body;
    const contact = contactFrom(req.body);

    if (!contact || !otp) {
      return res.status(400).json({ message: "Mobile number or email and the code are required" });
    }

    if (password && password.length < 8) {
      return res.status(400).json({ message: "Password must be at least 8 characters long" });
    }

    const result = await checkOtp(contact.key, otp);
    if (!result.ok) {
      return res.status(400).json({ message: result.message });
    }

    const tempUserData = await TempUser.findOne({ phone: contact.key });
    if (!tempUserData) {
      return res.status(400).json({ message: "Registration session expired. Please register again." });
    }

    const hashedPassword = password ? await bcrypt.hash(password, 10) : tempUserData.password;
    if (!hashedPassword) {
      return res.status(400).json({ message: "Please set a password to finish creating your account" });
    }

    if (await User.exists(contact.userQuery)) {
      await OTP.deleteOne({ phone: contact.key });
      await TempUser.deleteOne({ phone: contact.key });
      return res.status(400).json({ message: "This account is already registered. Please log in." });
    }

    await User.create({
      name: tempUserData.name,
      ...contact.userQuery,
      password: hashedPassword,
      role: "student",
    });

    await OTP.deleteOne({ phone: contact.key });
    await TempUser.deleteOne({ phone: contact.key });

    res.status(201).json({ success: true, message: "User registered successfully" });
  } catch (error) {
    console.error("OTP Verification error:", error);
    res.status(500).json({ message: "Server error during OTP verification" });
  }
};

// Login user
export const loginUser = async (req, res) => {
  try {
    const { password } = req.body;
    const contact = contactFrom(req.body);
    if (!contact || !password) {
      return res.status(400).json({ message: "Enter your mobile number or email and password" });
    }

    // Check if user exists (by mobile number or email)
    const user = await User.findOne(contact.userQuery);
    if (!user) {
      return res.status(404).json({ message: "User not found" });
    }
    
    // Check password
    const isPasswordValid = await bcrypt.compare(password, user.password);
    if (!isPasswordValid) {
      return res.status(401).json({ message: "Invalid credentials" });
    }
    
    // Generate JWT token
    const token = jwt.sign(
      { id: user._id, phone: user.phone, role: user.role },
      process.env.JWT_SECRET,
      { expiresIn: "30d" }
    );
    
    // Return user data and token (without password)
    const userObject = user.toObject();
    delete userObject.password;
    
    res.status(200).json({
      message: "Login successful",
      user: userObject,
      token
    });
    
  } catch (error) {
    console.error("Login error:", error);
    res.status(500).json({ message: "Server error during login" });
  }
};



// Admin-only sign in with email + password (used by the /admin/login page)
export const adminLogin = async (req, res) => {
  try {
    const email = String(req.body?.email || "").trim().toLowerCase();
    const password = String(req.body?.password || "");

    if (!email || !password) {
      return res.status(400).json({ message: "Email and password are required" });
    }

    const user = await User.findOne({ email, role: "admin" });
    // Same message for unknown email and wrong password, so accounts can't be probed
    if (!user || !(await bcrypt.compare(password, user.password))) {
      return res.status(401).json({ message: "Invalid admin email or password" });
    }

    const token = jwt.sign(
      { id: user._id, phone: user.phone, role: user.role },
      process.env.JWT_SECRET,
      { expiresIn: "30d" }
    );

    const userObject = user.toObject();
    delete userObject.password;

    res.status(200).json({ message: "Login successful", user: userObject, token });
  } catch (error) {
    console.error("Admin login error:", error);
    res.status(500).json({ message: "Server error during login" });
  }
};

export const createAdmin = async (req, res) => {
  try {
    const { name, phone, password } = req.body;

    // Check if the requester is an admin
    const requestingUser = req.user;
    if (!requestingUser || requestingUser.role !== "admin") {
      return res.status(403).json({ 
        success: false, 
        message: "Only administrators can create new admins" 
      });
    }

    // Validate input
    if (!name || !phone || !password) {
      return res.status(400).json({ 
        success: false, 
        message: "Please provide all required fields" 
      });
    }

    // Check if user already exists
    const existingUser = await User.findOne({ phone });
    if (existingUser) {
      return res.status(400).json({ 
        success: false, 
        message: "User with this phone number already exists" 
      });
    }

    // Hash password
    const salt = await bcrypt.genSalt(10);
    const hashedPassword = await bcrypt.hash(password, salt);

    // Create new admin user
    const newAdmin = new User({
      name,
      phone,
      password: hashedPassword,
      role: "admin",
      subscription: {
        plan: "premium",
        endDate: new Date(Date.now() + 365 * 24 * 60 * 60 * 1000) // 1 year from now
      }
    });

    await newAdmin.save();

    // Remove password from response
    const adminResponse = newAdmin.toObject();
    delete adminResponse.password;

    res.status(201).json({
      success: true,
      message: "Admin created successfully",
      data: adminResponse
    });

  } catch (error) {
    console.error("Create admin error:", error);
    res.status(500).json({ 
      success: false, 
      message: "Error creating admin" 
    });
  }
};


 

export const getAllAdmins = async (req, res) => {
  try {
    const { search, page = 1, limit = 10 } = req.query;
    const skip = (page - 1) * limit;
    
    let query = { role: "admin" };

    if (search) {
      const searchRegex = new RegExp(search.trim(), "i");
      query.$or = [
        { name: searchRegex },
        { email: searchRegex },
        { phone: searchRegex }
      ];
    }

    const admins = await User.find(query)
      .select('-password')
      .skip(skip)
      .limit(parseInt(limit))
      .sort({ createdAt: -1 });

    const total = await User.countDocuments(query);

    return res.status(200).json({
      success: true,
      message: "Admins fetched successfully",
      data: {
        admins,
        totalPages: Math.ceil(total / limit),
        currentPage: parseInt(page),
        totalAdmins: total
      }
    });

  } catch (error) {
    console.error("Get all admins error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to fetch admins",
      error: error.message
    });
  }
};

export const removeAdmin = async (req, res) => {
  try {
    const { id } = req.params;

    // Check if admin exists
    const admin = await User.findById(id);
    if (!admin) {
      return res.status(404).json({
        success: false,
        message: "Admin not found"
      });
    }

    // Verify it's an admin account
    if (admin.role !== 'admin') {
      return res.status(400).json({
        success: false,
        message: "This user is not an admin"
      });
    }

    // Prevent self-deletion
    if (admin._id.toString() === req.user._id.toString()) {
      return res.status(400).json({
        success: false,
        message: "You cannot remove yourself"
      });
    }

    // Remove the admin
    await User.findByIdAndDelete(id);

    return res.status(200).json({
      success: true,
      message: "Admin removed successfully"
    });

  } catch (error) {
    console.error("Remove admin error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to remove admin",
      error: error.message
    });
  }
};


export const changePassword = async (req, res) => {
  try {
    const { oldPassword, newPassword } = req.body;
    const userId = req.user._id;

    // Validation
    if (!oldPassword || !newPassword) {
      return res.status(400).json({
        success: false,
        message: "Both old and new passwords are required"
      });
    }

    // Check password length
    if (newPassword.length < 6) {
      return res.status(400).json({
        success: false,
        message: "New password must be at least 6 characters long"
      });
    }

    // Get user with password
    const user = await User.findById(userId);
    if (!user) {
      return res.status(404).json({
        success: false,
        message: "User not found"
      });
    }

    // Verify old password
    const isMatch = await bcrypt.compare(oldPassword, user.password);
    if (!isMatch) {
      return res.status(400).json({
        success: false,
        message: "Old password is incorrect"
      });
    }

    // Hash new password
    const salt = await bcrypt.genSalt(10);
    const hashedPassword = await bcrypt.hash(newPassword, salt);

    // Update password
    await User.findByIdAndUpdate(userId, {
      password: hashedPassword
    });

    return res.status(200).json({
      success: true,
      message: "Password changed successfully"
    });

  } catch (error) {
    console.error("Change password error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to change password",
      error: error.message
    });
  }
};

export const forgotPassword = async (req, res) => {
  try {
    const contact = contactFrom(req.body);

    if (!contact) {
      return res.status(400).json({ success: false, message: "A valid mobile number or email is required" });
    }

    if (!(await User.exists(contact.userQuery))) {
      return res.status(404).json({
        success: false,
        message: contact.channel === "email" ? "No user found with this email" : "No user found with this phone number",
      });
    }

    await storeAndSendOtp(contact, "reset");

    return res.status(200).json({
      success: true,
      channel: contact.channel,
      message: contact.channel === "email" ? "Reset code sent to your email" : "OTP sent successfully for password reset",
    });
  } catch (error) {
    console.error("Forgot password error:", error);
    return res.status(500).json({ success: false, message: "Failed to process forgot password request" });
  }
};

export const resetPassword = async (req, res) => {
  try {
    const { otp, newPassword } = req.body;
    const contact = contactFrom(req.body);

    if (!contact || !otp || !newPassword) {
      return res.status(400).json({ success: false, message: "Mobile number or email, code and new password are required" });
    }

    if (newPassword.length < 8) {
      return res.status(400).json({ success: false, message: "Password must be at least 8 characters long" });
    }

    const result = await checkOtp(contact.key, otp);
    if (!result.ok) {
      return res.status(400).json({ success: false, message: result.message });
    }

    const user = await User.findOne(contact.userQuery);
    if (!user) {
      return res.status(404).json({ success: false, message: "User not found" });
    }

    await User.findByIdAndUpdate(user._id, { password: await bcrypt.hash(newPassword, 10) });
    await OTP.deleteOne({ phone: contact.key });

    return res.status(200).json({ success: true, message: "Password reset successfully" });
  } catch (error) {
    console.error("Reset password error:", error);
    return res.status(500).json({ success: false, message: "Failed to reset password" });
  }
};